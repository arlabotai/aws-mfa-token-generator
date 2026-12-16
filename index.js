import AWS from "aws-sdk";
import fs from "fs";
import os from "os";
import path from "path";
import readline from "readline";
import dotenv from "dotenv";
import { checkCredentials, isBlocked, printCredentialReport, redBackground } from "./credential-age.js";

dotenv.config();

const PROFILE = "default";
// Written by an earlier get-token build; only removed now.
const LEGACY_USER_PROFILE = "get-token-user";
const AWS_CREDS_PATH = path.join(os.homedir(), ".aws", "credentials");
// Written as a comment inside the profile: the AWS CLI and SDKs ignore it, get-token reads it to know if the session is still valid.
const EXPIRES_MARK = "# get-token expires:";

async function askQuestion(query) {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
    });
    return new Promise(resolve => rl.question(query, ans => {
        rl.close();
        resolve(ans);
    }));
}

function readCredentialsFile() {
    return fs.existsSync(AWS_CREDS_PATH) ? fs.readFileSync(AWS_CREDS_PATH, "utf8") : "";
}

function profileRegex(profile) {
    return new RegExp(`\\[${profile}\\][^\\[]*`, "gm");
}

/** The [default] profile as written by get-token: session token and expiration, if any. */
function readSession(profile = PROFILE) {
    const section = (readCredentialsFile().match(profileRegex(profile)) || [""])[0];
    const hasToken = /^\s*aws_session_token\s*=/m.test(section);
    const mark = section.split(/\r?\n/).find(line => line.startsWith(EXPIRES_MARK));
    const expiresAt = mark ? new Date(mark.slice(EXPIRES_MARK.length).trim()) : null;
    return { exists: section.trim() !== "", hasToken, expiresAt: expiresAt && !isNaN(expiresAt) ? expiresAt : null };
}

function updateAwsCredentials(newValues, profile = PROFILE) {
    const cleanedCreds = readCredentialsFile().replace(profileRegex(profile), "");

    const section = `[${profile}]
aws_access_key_id = ${newValues.aws_access_key_id}
aws_secret_access_key = ${newValues.aws_secret_access_key}
${newValues.aws_session_token ? `aws_session_token = ${newValues.aws_session_token}` : ""}
${newValues.expiration ? `${EXPIRES_MARK} ${newValues.expiration.toISOString()}` : ""}
`;

    // Someone without the AWS CLI has no ~/.aws folder yet.
    fs.mkdirSync(path.dirname(AWS_CREDS_PATH), { recursive: true });
    fs.writeFileSync(AWS_CREDS_PATH, cleanedCreds + section, { encoding: "utf8" });
}

/** Removes the temporary credentials from ~/.aws/credentials. */
function removeSession(profile = PROFILE) {
    const cleanedCreds = readCredentialsFile().replace(profileRegex(profile), "");
    fs.writeFileSync(AWS_CREDS_PATH, cleanedCreds, { encoding: "utf8" });
}

function formatLocal(date) {
    return date.toLocaleString();
}

function cancelSession(session) {
    removeSession();
    removeSession(LEGACY_USER_PROFILE);
    console.log("🛑 MFA session removed from [default] of ~/.aws/credentials.");
    if (session.expiresAt) console.log(`   It was valid until ${formatLocal(session.expiresAt)}`);
    console.log("   Restart the running projects (api, bots, Compass, terminals) so they drop the cached credentials.");
    console.log("   Note: AWS cannot revoke a session token early. A copy of it keeps working until it expires.");
}

async function createSession() {
    const serial = process.env.AWS_MFA_ARN;
    if (!serial) {
        console.error("❌ AWS_MFA_ARN not found in .env");
        process.exit(1);
    }

    // get MFA token
    const tokenCode = await askQuestion("Enter your MFA code: ");

    const sts = new AWS.STS({
        region: process.env.AWS_REGION,
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    });

    // The working role dev-<person>, assumed straight with the access key + MFA code (12 h). Mongo (MONGODB-AWS) only
    // accepts the role, so the access key alone no longer reaches it. Assuming it from a GetSessionToken session would
    // count as role chaining (1 h max). While the role does not exist yet, fall back to the MFA user session.
    let creds, roleName = null;
    const role = await assumeWorkingRole(sts, serial, tokenCode);
    if (role) {
        creds = role.Credentials;
        roleName = role.AssumedRoleUser.Arn.split("/")[1];
    } else {
        try {
            creds = (await sts.getSessionToken({ SerialNumber: serial, TokenCode: tokenCode }).promise()).Credentials;
        } catch (err) {
            console.error("❌ Error getting MFA session token:", err.code || err.message);
            console.error("   If the code was already used, wait for the next one and run get-token again.");
            process.exit(1);
        }
    }

    if (!creds) {
        console.error("❌ Could not obtain MFA credentials");
        process.exit(1);
    }

    // IAM can only be read with MFA, so the credential age is checked with the new session before saving it.
    const report = await checkCredentials({
        credentials: new AWS.Credentials(creds.AccessKeyId, creds.SecretAccessKey, creds.SessionToken),
        region: process.env.AWS_REGION,
        currentKeyId: process.env.AWS_ACCESS_KEY_ID
    });

    if (isBlocked(report)) {
        // Undo the login: the new session is not saved and any previous one is removed.
        removeSession();
        printCredentialReport(report);
        console.error("");
        console.error(redBackground(" ⛔ Login blocked until you fix it. The MFA session was not saved. "));
        process.exit(1);
    }

    removeSession(LEGACY_USER_PROFILE);
    updateAwsCredentials({
        aws_access_key_id: creds.AccessKeyId,
        aws_secret_access_key: creds.SecretAccessKey,
        aws_session_token: creds.SessionToken,
        expiration: new Date(creds.Expiration)
    });

    const until = formatLocal(new Date(creds.Expiration));
    console.log(roleName
        ? `✅ Role ${roleName} saved in [default] of ~/.aws/credentials (valid until ${until})`
        : `✅ MFA credentials saved in [default] of ~/.aws/credentials (valid until ${until})`);
    console.log("   Run get-token again to end the session.");
    printCredentialReport(report);
}

/**
 * Assumes dev-<local part of the IAM user name> with the access key and the MFA code. Returns null (and warns) if the
 * role does not exist or cannot be assumed. AWS_ROLE_ARN in .env overrides the role.
 */
async function assumeWorkingRole(sts, serial, tokenCode) {
    try {
        const identity = await sts.getCallerIdentity().promise();
        const userName = identity.Arn.split(":user/")[1] || "";
        const roleArn = process.env.AWS_ROLE_ARN || `arn:aws:iam::${identity.Account}:role/dev-${userName.split("@")[0]}`;
        return await sts.assumeRole({
            RoleArn: roleArn,
            // The IAM user name: the credential-age check reads it back from the session ARN.
            RoleSessionName: userName.replace(/[^\w+=,.@-]/g, "-").slice(0, 64),
            DurationSeconds: 12 * 3600,
            SerialNumber: serial,
            TokenCode: tokenCode
        }).promise();
    } catch (err) {
        console.warn(`⚠️  Working role not assumed (${err.code}: ${err.message})`);
        console.warn("   [default] gets your user session. Mongo of dev/staging will stop working once Atlas moves to the roles. Tell Leandro.");
        return null;
    }
}

async function printStatus(session, active) {
    if (active) {
        console.log(`🟢 MFA session active until ${formatLocal(session.expiresAt)}`);
        printCredentialReport(await checkCredentials({
            credentials: new AWS.SharedIniFileCredentials({ profile: PROFILE }),
            region: process.env.AWS_REGION,
            currentKeyId: process.env.AWS_ACCESS_KEY_ID
        }));
        return;
    }
    if (session.hasToken && session.expiresAt) console.log(`⚪ MFA session expired at ${formatLocal(session.expiresAt)}`);
    else if (session.hasToken) console.log("🟡 There is a session token in [default], but its expiration is unknown (created by an older get-token).");
    else console.log("⚪ No MFA session in [default].");
}

/**
 * npm start        toggle: ends the session if one is active, otherwise creates one
 * npm run on       always create a new session
 * npm run off      always end the session
 * npm run status   show the session state
 */
async function main() {
    const args = process.argv.slice(2);
    const session = readSession();
    const active = session.hasToken && session.expiresAt && session.expiresAt > new Date();

    if (args.includes("--status")) return printStatus(session, active);
    if (args.includes("--off")) return session.hasToken ? cancelSession(session) : printStatus(session, active);
    if (args.includes("--on")) return createSession();

    // Toggle. A token without a known expiration (older get-token) counts as active: the user can run it again to create one.
    if (active || (session.hasToken && !session.expiresAt)) return cancelSession(session);
    return createSession();
}

main().catch(err => console.error(err));
