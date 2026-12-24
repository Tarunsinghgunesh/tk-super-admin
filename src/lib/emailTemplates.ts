import { AppSettings, FounderSealMeta } from "@/types/vault";

export function escapeEmailHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Neutralizes Gmail / Apple Mail automatic blue-underlined linkification on
 * times (e.g. "10:30 AM"), dates ("2026-12-31"), numbered list markers ("01."),
 * domains ("tkwebsolutions.in"), phone numbers, and city names ("Bharatpur").
 * Inserts zero-width spaces ONLY inside HTML after escaping, keeping plain text clean.
 */
export function antiAutolinkHtml(val: unknown, textColor = "#111827"): string {
  let out = escapeEmailHtml(val);
  // Times like 10:30 -> 10&#8203;:30
  out = out.replace(/(\d{1,2}):(\d{2})/g, "$1&#8203;:$2");
  // ISO / slash dates like 2026-12-31 or 24/12/2026
  out = out.replace(/(\d{2,4})(-|\/)(\d{1,2})(-|\/)(\d{2,4})/g, "$1&#8203;$2$3&#8203;$4$5");
  // Numbered timetable prefixes like "01. "
  out = out.replace(/(^|\s)(\d{1,2})\.(?=\s)/g, "$1$2&#8203;.");
  // Domain dots in visible non-anchor text
  out = out.replace(/([a-z0-9-])\.(in|com|org|net)\b/gi, "$1&#8203;.$2");
  // Phone prefix & digits
  out = out.replace(/\+91\s?(\d{5})/g, "+&#8203;91 $1&#8203;");
  // City / state names often auto-linked to Maps by Gmail iOS/Android
  out = out.replace(/\b(Bharatpur|Rajasthan|Jaipur|Delhi|Brij Nagar)\b/gi, (m) =>
    m.length > 4 ? `${m.slice(0, 4)}&#8203;${m.slice(4)}` : m
  );
  return `<span style="color:${textColor} !important;text-decoration:none !important;">${out}</span>`;
}

export function wrapEmailShell(params: {
  previewText: string;
  innerTableRows: string;
  settings: Pick<AppSettings, "company_name" | "company_website" | "company_phone" | "company_email" | "company_address">;
}): string {
  const { previewText, innerTableRows, settings } = params;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escapeEmailHtml(settings.company_name)}</title>
  <style>
    a[x-apple-data-detectors],
    #MessageViewBody a,
    u + #tk-mail-body a,
    .ii a[href] {
      color: inherit !important;
      text-decoration: none !important;
      font-size: inherit !important;
      font-family: inherit !important;
      font-weight: inherit !important;
      line-height: inherit !important;
    }
  </style>
</head>
<body id="tk-mail-body" style="margin:0;padding:0;background-color:#FDF2F5;font-family:'Segoe UI',Helvetica,Arial,sans-serif;color:#111827;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeEmailHtml(previewText)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="background-color:#FDF2F5;padding:20px 10px;">
    <tr>
      <td align="center" valign="top">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FFFFFF" style="max-width:600px;width:100%;margin:0 auto;background-color:#FFFFFF;border:1px solid #F3C6D0;border-radius:14px;overflow:hidden;">
          ${innerTableRows}
          <tr>
            <td bgcolor="#6B1228" style="background-color:#6B1228;padding:14px 22px;text-align:center;">
              <p style="margin:0;font-size:11px;line-height:1.5;color:#FDF2F5;text-decoration:none;">
                ${antiAutolinkHtml(settings.company_name, "#FDF2F5")} &nbsp;|&nbsp;
                ${antiAutolinkHtml(settings.company_website, "#FDF2F5")} &nbsp;|&nbsp;
                ${antiAutolinkHtml(settings.company_phone, "#FDF2F5")}<br />
                ${antiAutolinkHtml(settings.company_address, "#FDE2E7")}
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderBodyRowsTable(fullMessage: string): string {
  const lines = String(fullMessage || "").replace(/\r/g, "").split("\n");
  const rowsHtml = lines
    .map((rawLine) => {
      const line = rawLine.trim();
      if (!line) {
        return `<tr><td style="height:8px;font-size:1px;line-height:1px;">&nbsp;</td></tr>`;
      }
      const isScheduleOrNumbered = /^(\d{1,2}\.|\*|-|•)\s+/.test(line);
      if (isScheduleOrNumbered) {
        return `<tr>
          <td style="padding:7px 10px;border-bottom:1px solid #FDF2F5;font-size:13.5px;line-height:1.55;color:#111827;background-color:#FFFFFF;">
            ${antiAutolinkHtml(line, "#111827")}
          </td>
        </tr>`;
      }
      return `<tr>
        <td style="padding:6px 0;font-size:13.5px;line-height:1.65;color:#111827;">
          ${antiAutolinkHtml(line, "#111827")}
        </td>
      </tr>`;
    })
    .join("");

  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;">
    ${rowsHtml}
  </table>`;
}

export interface NoticeEmailRenderInput {
  referenceNo: string;
  category: string;
  priority: string;
  audience: string;
  subject: string;
  body: string;
  preparedBy: string;
  recipientSummary: string;
  dispatchedAtIst: string;
  validUntil?: string | null;
  founderSeal: boolean;
  sealMeta?: FounderSealMeta | null;
  ctaUrl: string;
  ctaLabel?: string;
  attachmentFilename?: string | null;
}

export function buildNoticeEmailHtml(
  input: NoticeEmailRenderInput,
  settings: Pick<AppSettings, "company_name" | "company_website" | "company_phone" | "company_email" | "company_address">
): string {
  const priorityUpper = input.priority.toUpperCase();
  const priorityBg =
    input.priority === "urgent"
      ? "#FFFFFF"
      : input.priority === "high"
        ? "#FEF3C7"
        : "#FDF2F5";
  const priorityFg =
    input.priority === "urgent"
      ? "#6B1228"
      : input.priority === "high"
        ? "#92400E"
        : "#6B1228";

  const metaRows: Array<[string, string]> = [
    ["Reference", input.referenceNo],
    ["Priority", priorityUpper],
    ["Prepared By", input.preparedBy],
    ["Recipients", input.recipientSummary],
    ["Dispatched (IST)", input.dispatchedAtIst],
  ];
  if (input.validUntil) {
    metaRows.push(["Valid Until", input.validUntil]);
  }
  if (input.founderSeal && input.sealMeta?.seal_id) {
    metaRows.push(["Seal ID", input.sealMeta.seal_id]);
  }

  const metaTableHtml = `
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="width:100%;background-color:#FDF2F5;border:1px solid #F3C6D0;border-radius:10px;border-collapse:separate;margin-bottom:18px;">
    ${metaRows
      .map(
        ([k, v], idx) => `<tr>
          <td width="34%" valign="top" style="padding:${idx === 0 ? "11px" : "6px"} 12px ${idx === metaRows.length - 1 ? "11px" : "6px"} 14px;font-size:12px;font-weight:700;color:#6B1228;border-bottom:${idx === metaRows.length - 1 ? "0" : "1px solid #F8DDE4"};">
            ${escapeEmailHtml(k)}
          </td>
          <td width="66%" valign="top" style="padding:${idx === 0 ? "11px" : "6px"} 14px ${idx === metaRows.length - 1 ? "11px" : "6px"} 8px;font-size:12px;font-weight:600;color:#111827;border-bottom:${idx === metaRows.length - 1 ? "0" : "1px solid #F8DDE4"};">
            ${antiAutolinkHtml(v, "#111827")}
          </td>
        </tr>`
      )
      .join("")}
  </table>`;

  const sealCardHtml =
    input.founderSeal && input.sealMeta
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FDF2F5" style="width:100%;background-color:#FDF2F5;border:1.5px dashed #6B1228;border-radius:10px;margin-top:18px;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0 0 4px;font-size:10.5px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;color:#6B1228;">
                Official Founder Seal &amp; Digital Signature
              </p>
              <p style="margin:0 0 3px;font-size:13px;font-weight:700;color:#111827;">
                ${antiAutolinkHtml(input.sealMeta.signed_by, "#111827")} &mdash; ${antiAutolinkHtml(input.sealMeta.designation, "#4B5563")}
              </p>
              <p style="margin:0;font-size:11.5px;font-family:Consolas,Courier,monospace;font-weight:700;color:#6B1228;">
                Seal ID: ${antiAutolinkHtml(input.sealMeta.seal_id, "#6B1228")} &nbsp;|&nbsp; ${antiAutolinkHtml(input.dispatchedAtIst, "#6B1228")}
              </p>
            </td>
          </tr>
        </table>`
      : "";

  const attachmentBannerHtml = input.attachmentFilename
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin-top:14px;border:1px solid #F3C6D0;border-radius:8px;background-color:#FFFFFF;">
        <tr>
          <td style="padding:9px 12px;font-size:12px;color:#4B5563;">
            <strong style="color:#6B1228;">Attached PDF:</strong> ${antiAutolinkHtml(input.attachmentFilename, "#111827")}
          </td>
        </tr>
      </table>`
    : "";

  const innerTableRows = `
    <tr>
      <td bgcolor="#6B1228" style="background-color:#6B1228;padding:20px 24px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
          <tr>
            <td valign="middle">
              <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#FDF2F5;">
                ${antiAutolinkHtml(settings.company_name, "#FDF2F5")} &bull; ${escapeEmailHtml(input.category.toUpperCase())}
              </p>
            </td>
            <td align="right" valign="middle">
              <span style="display:inline-block;background-color:${priorityBg};color:${priorityFg};padding:3px 10px;border-radius:999px;font-size:10.5px;font-weight:800;letter-spacing:0.6px;text-transform:uppercase;">
                ${escapeEmailHtml(priorityUpper)}
              </span>
            </td>
          </tr>
          <tr>
            <td colspan="2" style="padding-top:8px;">
              <h1 style="margin:0;font-size:19px;line-height:1.35;font-weight:800;color:#FFFFFF;">
                ${antiAutolinkHtml(input.subject, "#FFFFFF")}
              </h1>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:22px 24px;">
        ${metaTableHtml}
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border:1px solid #F3C6D0;border-radius:10px;overflow:hidden;">
          <tr>
            <td bgcolor="#FDF2F5" style="background-color:#FDF2F5;padding:8px 14px;border-bottom:1px solid #F3C6D0;font-size:11px;font-weight:800;letter-spacing:0.8px;text-transform:uppercase;color:#6B1228;">
              Official Notice / Schedule Details
            </td>
          </tr>
          <tr>
            <td style="padding:12px 14px;">
              ${renderBodyRowsTable(input.body)}
            </td>
          </tr>
        </table>
        ${attachmentBannerHtml}
        ${sealCardHtml}
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px;">
          <tr>
            <td align="left">
              <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  <td bgcolor="#6B1228" style="background-color:#6B1228;border-radius:9px;">
                    <a href="${escapeEmailHtml(input.ctaUrl)}" target="_blank" style="display:inline-block;padding:11px 20px;font-size:13px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:9px;">
                      ${escapeEmailHtml(input.ctaLabel || "Open Full Notice in Vault")}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  `;

  return wrapEmailShell({
    previewText: `${input.category.toUpperCase()} (${priorityUpper}): ${input.subject}`,
    innerTableRows,
    settings,
  });
}

export function buildNoticeEmailText(
  input: NoticeEmailRenderInput,
  settings: Pick<AppSettings, "company_name" | "company_website" | "company_phone">
): string {
  const lines = [
    `${settings.company_name.toUpperCase()} — ${input.category.toUpperCase()}`,
    `Reference: ${input.referenceNo}`,
    `Priority: ${input.priority.toUpperCase()}`,
    `Prepared By: ${input.preparedBy}`,
    `Recipients: ${input.recipientSummary}`,
    `Dispatched (IST): ${input.dispatchedAtIst}`,
    input.validUntil ? `Valid Until: ${input.validUntil}` : "",
    input.founderSeal && input.sealMeta ? `Seal ID: ${input.sealMeta.seal_id}` : "",
    ``,
    input.subject,
    `-`.repeat(40),
    input.body,
    ``,
    input.founderSeal && input.sealMeta
      ? `-- Founder Seal & Signature --\n${input.sealMeta.signed_by} (${input.sealMeta.designation})\nSeal ID: ${input.sealMeta.seal_id}`
      : "",
    ``,
    `${input.ctaLabel || "Open Full Notice in Vault"}: ${input.ctaUrl}`,
    `— ${settings.company_name} (${settings.company_website} | ${settings.company_phone})`,
  ];
  return lines.filter((l, idx) => l !== "" || (idx > 0 && lines[idx - 1] !== "")).join("\n");
}
