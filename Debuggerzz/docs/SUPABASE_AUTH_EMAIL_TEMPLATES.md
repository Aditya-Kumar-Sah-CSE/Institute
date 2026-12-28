# Supabase Auth Email Templates (Manual Update Required)

Because **Supabase Auth** sends signup confirmation and password-reset emails independently over Brevo SMTP, application code **cannot** edit Supabase Auth templates or automatically count those sends inside `email_daily_counters` without explicit dashboard changes.

> **Do not overwrite production Supabase Auth settings without reviewing and testing first.**

To align Supabase Auth emails with the mandatory **Debuggerzz** branding and canonical app link (`https://institute-ashen.vercel.app`), copy the matching HTML snippets below into:
**Supabase Dashboard → Authentication → Email Templates**.

## 1. Confirm Signup (`signup_confirmation`)

- **Subject:** `Confirm your Debuggerzz account`
- **HTML Body:**

```html
<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:#f5f5f5;color:#111111;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f5f5f5;padding:20px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff;border:1px solid #e5e5e5;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:16px 24px;background:#0a0a0a;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="color:#22c55e;font-weight:800;font-size:15px;letter-spacing:0.05em;">DEBUGGERZZ</span>
                    <span style="color:#a3a3a3;font-size:12px;margin-left:8px;">Account Verification</span>
                  </td>
                  <td align="right">
                    <a href="https://institute-ashen.vercel.app" style="display:inline-block;background:#22c55e;color:#0a0a0a;font-size:12px;font-weight:700;text-decoration:none;padding:6px 12px;border-radius:6px;">Open App &rarr;</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <h1 style="margin:0 0 12px 0;font-size:21px;color:#111111;">Confirm your email address</h1>
              <p style="margin:0 0 18px 0;font-size:14px;line-height:1.6;color:#525252;">Welcome to Debuggerzz! Click the button below to verify your email and start learning.</p>
              <a href="{{ .ConfirmationURL }}" style="display:inline-block;background:#15803d;color:#ffffff;font-weight:700;font-size:14px;text-decoration:none;padding:11px 20px;border-radius:8px;">Confirm Account &rarr;</a>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background:#fafafa;border-top:1px solid #e5e5e5;color:#737373;font-size:12px;line-height:1.5;">
              <p style="margin:0 0 6px 0;">Debuggerzz · <a href="https://institute-ashen.vercel.app" style="color:#15803d;font-weight:600;text-decoration:none;">institute-ashen.vercel.app</a></p>
              <p style="margin:0;">If you did not create this account, you can safely ignore this email.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
```

## 2. Reset Password (`password_reset`)

- **Subject:** `Reset your Debuggerzz password`
- **HTML Body:** Same wrapper as above, replacing heading/copy/button with:
  - Heading: `Reset your password`
  - Body: `Click the button below to choose a new password for your Debuggerzz account. This link expires shortly.`
  - CTA Button: `<a href="{{ .ConfirmationURL }}" ...>Reset Password &rarr;</a>`

## Shared Brevo Quota Note

- Brevo Free allows **300 emails/day** shared across **all** senders on the account.
- Debuggerzz enforces a conservative **`240/day`** application cap, reserving **`60/day`** headroom for Supabase Auth confirmation and password-reset emails.
- If signup traffic spikes above 60/day, lower `email_schedule_config.daily_email_cap` in the database or `/admin` accordingly.

