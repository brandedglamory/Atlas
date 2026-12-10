export async function sendVerificationEmail({
  to,
  token,
  apiKey,
  from,
  publicUrl,
  apiUrl = "https://api.resend.com/emails",
  fetchImpl = fetch
}) {
  if (!apiKey || !from || !publicUrl) {
    throw new Error("Email verification provider is not configured");
  }
  let base;
  try { base = new URL(publicUrl); }
  catch { throw new Error("Public application URL is invalid"); }
  if (base.protocol !== "https:" || base.username || base.password) {
    throw new Error("Public application URL must be HTTPS");
  }
  if (typeof to !== "string" || !to.includes("@") || typeof token !== "string" || token.length < 32) {
    throw new Error("Verification recipient or token is invalid");
  }
  const verifyUrl = new URL("/verify", base);
  verifyUrl.searchParams.set("token", token);
  const endpoint = new URL(apiUrl);
  const localTestEndpoint = endpoint.protocol === "http:" &&
    (endpoint.hostname === "127.0.0.1" || endpoint.hostname === "localhost");
  const approvedResendEndpoint = endpoint.protocol === "https:" &&
    endpoint.hostname === "api.resend.com" && endpoint.pathname === "/emails";
  if (!localTestEndpoint && !approvedResendEndpoint) {
    throw new Error("Email provider endpoint is not approved");
  }
  const response = await fetchImpl(endpoint.toString(), {
    method: "POST",
    headers: {
      "authorization": "Bearer " + apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: "Verify your ATLAS account",
      text: "Verify your ATLAS account by opening this link: " + verifyUrl.toString(),
      html: "<p>Verify your ATLAS account to finish registration.</p><p><a href=\"" +
        verifyUrl.toString() + "\">Verify email address</a></p><p>This link expires in 30 minutes. If you did not request an account, ignore this message.</p>"
    }),
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Verification email provider returned HTTP " + response.status);
  return { accepted: true };
}
