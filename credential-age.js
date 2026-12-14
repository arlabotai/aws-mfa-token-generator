import AWS from "aws-sdk";

/**
 * How long each IAM credential has left according to the HIPAA conformance pack rules of AWS Config
 * (infrastructure/aws-config-conformance-packs/deploy.yaml). Hardcoded on purpose: it is not read from .env so nobody loosens it.
 */
export const MAX_AGE_DAYS = 90;
export const WARN_DAYS = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export const RULES = {
    rotated: "access-keys-rotated-conformance-pack",
    unused: "iam-user-unused-credentials-check-conformance-pack"
};

const ICONS = { ok: "✅", warn: "⚠️ ", expired: "🔺" };
// Expired lines in red. Emojis keep their own color, so the icon is the red triangle. No color when piped or with NO_COLOR.
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const red = text => (useColor ? `[31m${text}[0m` : text);
export const redBackground = text => (useColor ? `[41m[97m${text}[0m` : text);

/** State of a credential whose 90-day clock started at `since`. Expired at exactly 90 days: there is no grace period. */
export function evaluate(since, now = new Date()) {
    const expiresAt = new Date(since.getTime() + MAX_AGE_DAYS * DAY_MS);
    const msLeft = expiresAt.getTime() - now.getTime();
    if (msLeft <= 0) return { state: "expired", expiresAt, daysLeft: 0, daysOverdue: Math.floor((now.getTime() - expiresAt.getTime()) / DAY_MS) };
    return { state: msLeft <= WARN_DAYS * DAY_MS ? "warn" : "ok", expiresAt, daysLeft: Math.ceil(msLeft / DAY_MS) };
}

function maskKey(id) {
    return `${id.slice(0, 4)}…${id.slice(-4)}`;
}

function formatDate(date) {
    return date.toLocaleDateString();
}

function errorText(err) {
    return err && err.code ? `${err.code}: ${err.message}` : String(err);
}

/**
 * Builds the list of credentials to check from what IAM returned. Pure, so the tests do not need AWS.
 * keys: [{ AccessKeyId, Status, CreateDate, LastUsedDate? (undefined = could not be read, null = never used) }]
 * password: null when the user has no console access, otherwise { createDate, lastUsed }
 */
export function buildItems({ keys, password, currentKeyId, accountId }, now = new Date()) {
    const items = [];
    for (const key of keys.filter(k => k.Status === "Active")) {
        const isCurrent = key.AccessKeyId === currentKeyId;
        const label = `Access key ${maskKey(key.AccessKeyId)}`;
        items.push({
            label,
            rule: RULES.rotated,
            since: key.CreateDate,
            remedy: "Rotate it: IAM → your user → Security credentials → Create access key, put it in .env and delete the old one.",
            ...evaluate(key.CreateDate, now)
        });
        // The key get-token runs with was used just now (GetSessionToken), even if LastUsedDate lags behind.
        if (isCurrent || key.LastUsedDate === undefined) continue;
        const since = key.LastUsedDate || key.CreateDate;
        items.push({
            label: `${label} ${key.LastUsedDate ? "(not used)" : "(never used)"}`,
            rule: RULES.unused,
            since,
            remedy: "Delete it: IAM → your user → Security credentials.",
            ...evaluate(since, now)
        });
    }
    if (password) {
        const since = password.lastUsed || password.createDate;
        items.push({
            label: `Console password${password.lastUsed ? "" : " (never used)"}`,
            rule: RULES.unused,
            since,
            remedy: `Sign in to the AWS console once: https://${accountId || "<account>"}.signin.aws.amazon.com/console`,
            ...evaluate(since, now)
        });
    }
    return items;
}

async function listAllUsers(iam) {
    const users = [];
    let marker;
    do {
        const page = await iam.listUsers(marker ? { Marker: marker } : {}).promise();
        users.push(...page.Users);
        marker = page.IsTruncated ? page.Marker : undefined;
    } while (marker);
    return users;
}

/**
 * Reads the caller's own credentials from IAM. Needs an MFA session: without MFA the SCP and DenyWithoutMFA deny IAM.
 * Never throws: whatever could not be read goes to `errors` (fail-open).
 */
export async function checkCredentials({ credentials, region, currentKeyId, now = new Date() }) {
    const sts = new AWS.STS({ credentials, region });
    const iam = new AWS.IAM({ credentials, region });
    const errors = [];

    let userName, accountId;
    try {
        const identity = await sts.getCallerIdentity().promise();
        accountId = identity.Account;
        const match = identity.Arn.match(/:user\/(?:.*\/)?([^/]+)$/);
        if (!match) return { userName: identity.Arn, items: [], errors: [`${identity.Arn} is not an IAM user`] };
        userName = match[1];
    } catch (err) {
        return { userName: null, items: [], errors: [`who am I (sts:GetCallerIdentity): ${errorText(err)}`] };
    }

    let keys = [];
    try {
        keys = (await iam.listAccessKeys({ UserName: userName }).promise()).AccessKeyMetadata;
    } catch (err) {
        errors.push(`access keys (iam:ListAccessKeys): ${errorText(err)}`);
    }

    let lastUsedError;
    for (const key of keys.filter(k => k.Status === "Active" && k.AccessKeyId !== currentKeyId)) {
        try {
            const res = await iam.getAccessKeyLastUsed({ AccessKeyId: key.AccessKeyId }).promise();
            key.LastUsedDate = res.AccessKeyLastUsed && res.AccessKeyLastUsed.LastUsedDate ? res.AccessKeyLastUsed.LastUsedDate : null;
        } catch (err) {
            lastUsedError = err;
        }
    }
    if (lastUsedError) errors.push(`last use of your other keys (iam:GetAccessKeyLastUsed): ${errorText(lastUsedError)}`);

    let password = null;
    try {
        const profile = (await iam.getLoginProfile({ UserName: userName }).promise()).LoginProfile;
        password = { createDate: profile.CreateDate, lastUsed: null };
        try {
            const me = (await listAllUsers(iam)).find(u => u.UserName === userName);
            if (me && me.PasswordLastUsed) password.lastUsed = me.PasswordLastUsed;
        } catch (err) {
            password = null;
            errors.push(`last console sign-in (iam:ListUsers): ${errorText(err)}`);
        }
    } catch (err) {
        if (err.code !== "NoSuchEntity") errors.push(`console password (iam:GetLoginProfile): ${errorText(err)}`);
    }

    return { userName, items: buildItems({ keys, password, currentKeyId, accountId }, now), errors };
}

export function isBlocked(report) {
    return report.items.some(item => item.state === "expired");
}

/** Only credentials with a problem (about to expire or expired) and checks that could not run. Prints nothing when all is fine. */
export function printCredentialReport(report) {
    const problems = report.items.filter(item => item.state !== "ok");
    if (!problems.length && !report.errors.length) return;
    console.log("");
    console.log(`🔑 IAM credentials${report.userName ? ` of ${report.userName}` : ""} (max ${MAX_AGE_DAYS} days)`);
    for (const item of problems) {
        let status;
        if (item.state === "expired") status = item.daysOverdue === 0 ? "expired today" : `expired ${item.daysOverdue} day(s) ago`;
        else status = `${item.daysLeft} day(s) left`;
        const rule = item.rule.replace("-conformance-pack", "");
        const paint = item.state === "expired" ? red : text => text;
        console.log(`   ${ICONS[item.state]} ${paint(`${item.label}: ${status} (${formatDate(item.expiresAt)}) · ${rule}`)}`);
        console.log(paint(`      → ${item.remedy}`));
    }
    for (const error of report.errors) {
        console.log(`   ⚠️  Could not check ${error}`);
    }
}
