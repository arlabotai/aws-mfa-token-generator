# Project: get-token

This project allows you to obtain a temporary AWS token using MFA (Multi-Factor Authentication). The generated credentials are valid for `12 hours`.

## Environment requirements (`.env`)

**Team:** If you have questions about the `.env` configuration or project usage, contact the repository maintainer.
To run the project, you must create a `.env` file in the root directory with the following variables:

```
AWS_ACCESS_KEY_ID=your_access_key_id
AWS_SECRET_ACCESS_KEY=your_secret_access_key
AWS_MFA_ARN=arn:aws:iam::123456789012:mfa/your-user
AWS_REGION=us-east-1
# Optional: auto MFA (see "Automatic MFA (TOTP)" below)
# AWS_MFA_TOTP_SECRET=JBSWY3DPEHPK3PXP...
```

- `AWS_ACCESS_KEY_ID`: Your AWS Access Key ID.
- `AWS_SECRET_ACCESS_KEY`: Your AWS Secret Access Key.
- `AWS_MFA_ARN`: ARN of the MFA device associated with your AWS user.
- `AWS_REGION`: AWS region to use (e.g., `us-east-1`).
- `AWS_MFA_TOTP_SECRET` *(optional)*: Base32 secret key of a virtual MFA device. If set, the script generates the 6-digit MFA code by itself and doesn't prompt for it. If empty or missing, the script asks for the code as usual.

**Note:** Do not share your `.env` file or credentials.

## Usage

1. Install dependencies:
   ```sh
   npm install
   ```
2. Run the main script:
   ```sh
   npm run start
   ```
3. Close all <arla> projects in your editor (VS Code) to reset the terminals and clear any cached profiles from the session.

### Working role (since 2026-12)

With your access key and the MFA code, get-token assumes your working role `dev-<your user name before the @>` and writes **the role session** to `[default]` (12 h).

- Mongo of dev and staging (MONGODB-AWS) accepts only the role, so your access key alone, without MFA, does not reach it.
- The role has the same AWS permissions as your group.
- If the role does not exist yet, get-token warns and keeps your user session in `[default]`, as before.
- `AWS_ROLE_ARN` in `.env` overrides the role (rarely needed).

### Start and end the session with the same command

`npm run start` works as an on/off switch:

| Current state | What `npm run start` does |
|---|---|
| No session, or the session expired | Asks for the MFA code and creates a 12 h session in `[default]` |
| Active session | Ends it: removes the temporary credentials from `[default]` |

To force one action:

```sh
npm run on       # always create a new session (e.g. to renew it before it expires)
npm run off      # always end the session
npm run status   # only show whether there is a session and until when
```

The expiration is saved as a comment in `~/.aws/credentials` (`# get-token expires: ...`); the AWS CLI and SDKs ignore it.

> Ending the session only removes the credentials from this machine. AWS cannot revoke a session token before it expires, so a copy of it keeps working until then. After ending it, restart the running projects (api, bots, Compass, terminals) so they drop the cached credentials.

## Credential age check (HIPAA rules)

Every time get-token creates a session (`npm run start` / `npm run on`) and in `npm run status` with an active session, it checks how long your IAM credentials have left according to the AWS Config rules of the HIPAA conformance pack (90 days). Only the ones with a problem are shown; when everything is fine it prints nothing:

| Line | Rule | The 90 days count from |
|---|---|---|
| Access key, rotation | `access-keys-rotated-conformance-pack` | When the key was created. Applies to every **active** key |
| Access key, last use | `iam-user-unused-credentials-check-conformance-pack` | Its last use (or its creation if never used). Shown for your **other** active keys; the one in get-token is used every login |
| Console password, last sign-in | `iam-user-unused-credentials-check-conformance-pack` | Your last console sign-in (or when the password was created) |

| State | When | What happens |
|---|---|---|
| ✅ | More than 5 days left | Not shown |
| ⚠️ | 5 days or less left | Warning with what to do |
| 🔺 (red) | 90 days reached (no grace period) | **Login blocked**: the MFA session is not saved, any previous one is removed from `[default]` and get-token exits with an error |

How to fix each one:
- **Rotate a key:** AWS console → IAM → Users → your user → Security credentials → Create access key. Put it in `.env` (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`), then Deactivate and Delete the old one.
- **Unused active key:** Deactivate and Delete it.
- **Unused password:** sign in to the AWS console with your user and MFA.

The check runs after the MFA code, because IAM can only be read with an MFA session. If IAM cannot be read (missing permission, network), the session is saved anyway and a `⚠️ Could not check ...` line says what was skipped. It is a reminder on your machine, not an AWS control: AWS Config still reports the rule.

Tests: `npm test`.

## Automatic MFA (TOTP)

Instead of typing the code from your authenticator app every time, the script can generate it from the secret key of a virtual MFA device.

1. **Get the secret key.** AWS only shows it when the virtual MFA device is registered; it can't be recovered from an existing device. In the IAM console go to **Security credentials → Multi-factor authentication (MFA) → Assign MFA device → Authenticator app**, click **Show secret key** and copy it. Scan the same QR code with your phone app too, so you still have the device on your phone.
   - You can add it as a second MFA device (IAM allows several per user) and keep your current one, or re-register your current one.
2. **Set `AWS_MFA_ARN`** to the ARN of *that* device (each MFA device has its own ARN; the code must come from the same device).
3. **Add the secret to `.env`:**
   ```
   AWS_MFA_TOTP_SECRET=JBSWY3DPEHPK3PXP...
   ```
   Spaces are ignored, so you can paste it as AWS displays it.
4. Run `npm install` (installs `otplib`) and then `npm run start`. You should see:
   ```
   🔐 MFA: usando TOTP desde AWS_MFA_TOTP_SECRET (.env)
   ✅ MFA credentials saved in [default] of ~/.aws/credentials (valid ~12h)
   ```

To go back to typing the code, remove or comment out `AWS_MFA_TOTP_SECRET`.

> ⚠️ **Security:** with the TOTP secret in `.env` next to your access keys, anyone who gets that file can generate MFA codes too, so on this machine MFA no longer acts as a second factor. Keep `.env` out of git (it's already in `.gitignore`), never share it, and only use this on your own machine. If the file leaks, delete that MFA device in IAM and rotate your access keys.

## Additional Documentation

This project generates temporary AWS access tokens (access key, secret key, and session token) and writes them to the file `~/.aws/credentials` for use with the AWS CLI and SDKs. The generated credentials are valid for 12 hours.

## Example

**IAM user configuration or permissions diagram: copy to .env**
![IAM user configuration](doc/user-iam.png)

**Example of an MFA code or MFA device screenshot: paste the MFA code**
![MFA code example](doc/mfa%20code.png)

**Access configuration with session token**
![Access configuration](doc/acces.png)

---

## Common errors:

0. Close all <arla> projects in your editor (VS Code) to reset the terminals and clear any cached profiles from the session.

1. `AccessDenied: User: arn:aws:iam::<ACCOUNT_ID>:user/user@example.com is not authorized to perform: s3:GetObject on resource: "arn:aws:s3:::<aws-resources>/<aws-resources-id>" with an explicit deny in an identity-based policy`

   This happens because you’re trying to access AWS resources directly with your user, and the applied policy doesn’t allow access for users without MFA.

   **Solution**: Run the project **aws-mfa-token-generator** using your MFA code to generate a new token valid for 12 hours.

2. `✈CredentialsProviderError: Could not load credentials from any providers` or `Error [CredentialsError]: Missing credentials in config, if using AWS_CONFIG_FILE, set AWS_SDK_LOAD_CONFIG=1`

   The configuration to load environment variables into the profile can’t be found.
   In this example, it’s using the `[mfa]` configuration by default — you can check it with the command `$env:AWS_PROFILE`.

   **Solution**: Change the configuration to use `[default]`.

   - review this config in vscode: and reset the IDE

      ![MFA code example](doc/profile_vscode.png)

   - In the CLI, run:

      **Windows**
      ```bash
      $env:AWS_PROFILE = "default"
      ```

      **mac/linux**
      ```bash
      export AWS_PROFILE=default
      ```


   ![MFA code example](doc/AWS_PROFILE_erro.png)

3. `AccessDenied ... MultiFactorAuthentication failed with invalid MFA one time pass code` (with `AWS_MFA_TOTP_SECRET` set)

   - The secret doesn't belong to the device in `AWS_MFA_ARN`: check that both come from the same MFA device.
   - Your PC clock is off: TOTP codes depend on the time. Sync the clock (Windows: **Settings → Time & language → Date & time → Sync now**).
   - You ran the script twice within the same 30 seconds and AWS rejected the reused code: wait ~30 s and try again.

4. `ExpiredToken: The provided token has expired.`

   This occurs when the token has expired — the temporary credentials generated with MFA last for 12 hours.

   **Solution**: Run the project **aws-mfa-token-generator** using your MFA code to generate a new token valid for another 12 hours.