import AWS from "aws-sdk";
import fs from "fs";
import os from "os";
import path from "path";
import readline from "readline";
import dotenv from "dotenv";
import { generateTotp } from "./gen-totp.js";
import { checkCredentials, isBlocked, printCredentialReport, redBackground } from "./credential-age.js";

dotenv.config();

const PROFILE = "default";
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

    const { code: tokenCode } = generateTotp();  

    const sts = new AWS.STS({
        region: process.env.AWS_REGION,
        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
    });

    let data;
    try {
        data = await sts.getSessionToken({ SerialNumber: serial, TokenCode: tokenCode }).promise();
    } catch (err) {
        console.error("❌ Error getting MFA session token:", err);
        process.exit(1);
    }

    if (!data.Credentials) {
        console.error("❌ Could not obtain MFA credentials");
        process.exit(1);
    }

    // IAM can only be read with MFA, so the credential age is checked with the new session before saving it.
    const report = await checkCredentials({
        credentials: new AWS.Credentials(data.Credentials.AccessKeyId, data.Credentials.SecretAccessKey, data.Credentials.SessionToken),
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

    // override [default] with temporary MFA credentials
    updateAwsCredentials({
        aws_access_key_id: data.Credentials.AccessKeyId,
        aws_secret_access_key: data.Credentials.SecretAccessKey,
        aws_session_token: data.Credentials.SessionToken,
        expiration: new Date(data.Credentials.Expiration)
    });

    console.log(`✅ MFA credentials saved in [default] of ~/.aws/credentials (valid until ${formatLocal(new Date(data.Credentials.Expiration))})`);
    console.log("   Run get-token again to end the session.");
    printCredentialReport(report);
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
