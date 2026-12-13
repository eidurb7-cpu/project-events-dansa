const serviceAccount = "dansa-wallet@dansa-wallet.iam.gserviceaccount.com"
const projectNumber = "294943033957"
const loyaltyClassId = "3388000000023108789.dansa_save_me_a_dance"
const objectId = "3388000000023108789.dansa_save_me_a_dance_20261226"
const noCache = { "Cache-Control": "no-store" }

export default {
  async fetch(request) {
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405, headers: { ...noCache, Allow: "GET" } })
    }

    const oidcToken = request.headers.get("x-vercel-oidc-token")
    if (process.env.VERCEL_ENV !== "production" || !oidcToken) {
      return new Response("Google Wallet is temporarily unavailable.", { status: 503, headers: noCache })
    }

    try {
      const deadline = AbortSignal.timeout(8000)
      const exchange = await fetch("https://sts.googleapis.com/v1/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: deadline,
        body: JSON.stringify({
          grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
          requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
          subjectTokenType: "urn:ietf:params:oauth:token-type:jwt",
          subjectToken: oidcToken,
          audience: `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/dansa-wallet-vercel/providers/vercel-production`,
          scope: "https://www.googleapis.com/auth/cloud-platform",
        }),
      })
      if (!exchange.ok) throw new Error(`Token exchange returned HTTP ${exchange.status}`)
      const { access_token: accessToken } = await exchange.json()
      if (typeof accessToken !== "string" || !accessToken) throw new Error("Missing Google access token")

      const now = Math.floor(Date.now() / 1000)
      const signed = await fetch(
        `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(serviceAccount)}:signJwt`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          signal: deadline,
          body: JSON.stringify({
            payload: JSON.stringify({
              iss: serviceAccount,
              aud: "google",
              typ: "savetowallet",
              iat: now,
              exp: now + 3600,
              origins: ["www.dansa.city", "dansa.city"],
              payload: { loyaltyObjects: [{ id: objectId, classId: loyaltyClassId, state: "ACTIVE" }] },
            }),
          }),
        },
      )
      if (!signed.ok) throw new Error(`Wallet signing returned HTTP ${signed.status}`)
      const { signedJwt } = await signed.json()
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(signedJwt ?? "")) throw new Error("Invalid Wallet signature response")

      return new Response(null, {
        status: 302,
        headers: { ...noCache, Location: `https://pay.google.com/gp/v/save/${signedJwt}` },
      })
    } catch (error) {
      console.error("DANSA Wallet link generation failed:", error.message)
      return new Response("Google Wallet is temporarily unavailable. Please try again later.", {
        status: 503,
        headers: noCache,
      })
    }
  },
}
