require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { GoogleGenAI } = require("@google/genai");

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(cors());
app.use(express.json({ limit: "1mb" }));

// ============================================================
// GEMINI CLIENT
// ============================================================

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!GEMINI_API_KEY) {
    console.error("❌ GEMINI_API_KEY is missing from .env");
    process.exit(1);
}

const client = new GoogleGenAI({
    apiKey: GEMINI_API_KEY,
});

const MODEL_NAME = "gemini-3.6-flash";

// ============================================================
// HELPER FUNCTIONS
// ============================================================

function isYes(value) {
    return (
        value === true ||
        value === "yes" ||
        value === "true" ||
        value === 1 ||
        value === "1"
    );
}

function isNo(value) {
    return (
        value === false ||
        value === "no" ||
        value === "false" ||
        value === 0 ||
        value === "0"
    );
}

function cleanArray(value) {
    if (!Array.isArray(value)) {
        return [];
    }

    return value
        .filter(item => item !== null && item !== undefined)
        .map(item => String(item).trim())
        .filter(item => item.length > 0);
}

function formatList(items) {
    const list = cleanArray(items);

    if (list.length === 0) {
        return "None specified";
    }

    return list.map(item => `- ${item}`).join("\n");
}

// ============================================================
// GEMINI GENERATION WITH RETRY
// ============================================================

async function generateWithRetry(prompt, maxRetries = 3) {

    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {

        try {

            console.log(
                `🤖 Gemini request attempt ${attempt}/${maxRetries}`
            );

            const response = await client.models.generateContent({
                model: MODEL_NAME,
                contents: prompt,
                config: {
                    temperature: 0.2,
                    maxOutputTokens: 12000,
                },
            });

            return response;

        } catch (error) {

            lastError = error;

            const status =
                error?.status ||
                error?.code ||
                error?.error?.code;

            console.error(
                `❌ Gemini attempt ${attempt} failed:`,
                error?.message || error
            );

            // Retry only temporary server/rate-limit errors.
            if (
                status === 503 ||
                status === 429 ||
                status === 500
            ) {

                if (attempt < maxRetries) {

                    const waitTime = attempt * 3000;

                    console.log(
                        `⏳ Temporary Gemini error. Retrying in ${waitTime}ms...`
                    );

                    await new Promise(resolve =>
                        setTimeout(resolve, waitTime)
                    );

                    continue;
                }
            }

            // Do not retry invalid model / API key / request errors.
            throw error;
        }
    }

    throw lastError;
}

// ============================================================
// HEALTH CHECK
// ============================================================

app.get("/", (req, res) => {

    res.json({
        success: true,
        message: "PrivacyGen backend is running",
        model: MODEL_NAME,
    });

});

// ============================================================
// GENERATE PRIVACY POLICY
// ============================================================

app.post("/api/generate-policy", async (req, res) => {

    try {

        const data = req.body || {};

        console.log("\n========================================");
        console.log("📥 DATA RECEIVED FROM FRONTEND");
        console.log("========================================");

        console.dir(data, {
            depth: null,
        });

        // ====================================================
        // NORMALIZE FRONTEND DATA
        // ====================================================

        const websiteUrl =
            data.websiteUrl || "Not provided";

        const websiteName =
            data.websiteName || "Not provided";

        const entityType =
            data.entityType || "Not provided";

        const country =
            data.country || "Not provided";

        const state =
            data.state || "Not provided";

        const personalInformation =
            cleanArray(data.personalInformation);

        const analyticsTools =
            cleanArray(data.analyticsTools);

        const customAnalytics =
            cleanArray(data.customAnalytics);

        const providers =
            cleanArray(data.providers);

        const customProviders =
            cleanArray(data.customProviders);

        const contactMethods =
            cleanArray(data.contactMethods);

        // ====================================================
        // FEATURE FLAGS
        // ====================================================

        /*
         * Frontend currently sends:
         *
         * analyticsEnabled: false
         * analytics: "yes"
         *
         * We use "analytics" as the primary feature selection
         * because that is what your current frontend sends.
         *
         * analyticsEnabled is also checked when available.
         */

        const analyticsEnabled =
            data.analytics !== undefined
                ? isYes(data.analytics)
                : isYes(data.analyticsEnabled);

        const emailsEnabled =
            isYes(data.emails);

        const adsEnabled =
            isYes(data.ads);

        const paymentsEnabled =
            isYes(data.payments);

        const remarketingEnabled =
            isYes(data.remarketing);

        const ccpaEnabled =
            isYes(data.ccpa);

        const gdprEnabled =
            isYes(data.gdpr);

        const caloppaEnabled =
            isYes(data.caloppa);

        const kidsUnder13Enabled =
            data.kidsUnder13 !== undefined
                ? isYes(data.kidsUnder13)
                : isYes(data.childrenUnder13);

        // ====================================================
        // LOG NORMALIZED OPTIONS
        // ====================================================

        console.log("\n========================================");
        console.log("⚙️ NORMALIZED OPTIONS");
        console.log("========================================");

        console.log({
            analyticsEnabled,
            emailsEnabled,
            adsEnabled,
            paymentsEnabled,
            remarketingEnabled,
            ccpaEnabled,
            gdprEnabled,
            caloppaEnabled,
            kidsUnder13Enabled,
        });

        // ====================================================
        // PROVIDERS
        // ====================================================

        const allProviders = [
            ...providers,
            ...customProviders,
        ];

        // Remove duplicates.
        const uniqueProviders = [
            ...new Set(allProviders),
        ];

        // ====================================================
        // ANALYTICS SERVICES
        // ====================================================

        const allAnalyticsServices = [
            ...analyticsTools,
            ...customAnalytics,
        ];

        const uniqueAnalyticsServices = [
            ...new Set(allAnalyticsServices),
        ];

        // ====================================================
        // BUILD DATA SUMMARY FOR AI
        // ====================================================

        const websiteInformation = `
Website Name:
${websiteName}

Website URL:
${websiteUrl}

Entity Type:
${entityType}

Country:
${country}

State / Province:
${state}
`;

        const collectedInformation = `
The website collects the following personal information categories:

${formatList(personalInformation)}
`;

        const privacyFeatures = `
Analytics:
${analyticsEnabled ? "YES" : "NO"}

Email Communications:
${emailsEnabled ? "YES" : "NO"}

Advertising:
${adsEnabled ? "YES" : "NO"}

Payments:
${paymentsEnabled ? "YES" : "NO"}

Remarketing:
${remarketingEnabled ? "YES" : "NO"}

CCPA / CPRA:
${ccpaEnabled ? "YES" : "NO"}

GDPR:
${gdprEnabled ? "YES" : "NO"}

CalOPPA:
${caloppaEnabled ? "YES" : "NO"}

Children Under 13:
${kidsUnder13Enabled ? "YES" : "NO"}
`;

        const analyticsInformation = `
Analytics services selected:

${formatList(uniqueAnalyticsServices)}
`;

        const providerInformation = `
Third-party services / providers selected:

${formatList(uniqueProviders)}
`;

        const contactInformation = `
Available contact methods:

${formatList(contactMethods)}
`;

        // ====================================================
        // MAIN PROMPT
        // ====================================================

        const prompt = `
You are a professional privacy-policy drafting assistant.

Your task is to generate a complete, professional Privacy Policy
for the website described below.

IMPORTANT RULES:

1. Use ONLY the information explicitly provided in this prompt.

2. DO NOT invent:
   - services
   - cookies
   - databases
   - payment processors
   - analytics providers
   - advertising networks
   - remarketing services
   - data categories
   - business practices
   - security practices
   - third-party services

3. If a feature is marked NO, DO NOT write that the website uses
   that feature.

4. If a feature is marked YES, include an appropriate section
   explaining it.

5. Do not claim that a specific third-party provider is used unless
   that provider is explicitly listed.

6. If analytics is YES and analytics services are listed,
   mention those services.

7. If analytics is YES but no analytics service is listed,
   describe analytics generally without inventing a provider.

8. If payments are NO, do not include a payment-processing section.

9. If advertising is NO, do not include an advertising section.

10. If remarketing is NO, do not include a remarketing section.

11. If email communications are NO, do not include an email
    communications section.

12. If GDPR is YES, include a GDPR-related section.

13. If CCPA / CPRA is YES, include a CCPA / CPRA-related section.

14. If CalOPPA is YES, include a CalOPPA-related section.

15. If children under 13 is YES, include an appropriate
    children's privacy section.

16. If children under 13 is NO, do not claim that the website
    knowingly collects information from children under 13.

17. Include contact information instructions based ONLY on the
    contact methods provided.

18. Do not invent an email address, physical address, phone number,
    or URL other than the website URL provided above.

19. Do not provide legal advice.

20. Add a short statement that the Privacy Policy should be reviewed
    for legal compliance where appropriate.

21. Use professional and clear legal-style language.

22. Do not mention that you are an AI.

23. Do not mention this prompt.

24. Do not call the document a test, sample, dummy, or example.

25. Use Markdown formatting.

26. Use clean numbered headings.

27. IMPORTANT:
    Number sections sequentially.
    Do NOT hard-code section numbers.
    If a section is omitted, the next section must still have the
    correct sequential number.

28. Do not create empty sections.

29. The final response must contain ONLY the Privacy Policy.

30. Do not add a preface such as:
    "Here is your Privacy Policy."

31. Do not add a conclusion outside the Privacy Policy.

============================================================
WEBSITE INFORMATION
============================================================

${websiteInformation}

============================================================
PERSONAL INFORMATION COLLECTED
============================================================

${collectedInformation}

============================================================
PRIVACY FEATURES
============================================================

${privacyFeatures}

============================================================
ANALYTICS INFORMATION
============================================================

${analyticsInformation}

============================================================
THIRD-PARTY PROVIDERS
============================================================

${providerInformation}

============================================================
CONTACT METHODS
============================================================

${contactInformation}

============================================================
POLICY GENERATION REQUIREMENTS
============================================================

Create the Privacy Policy using the following logic.

ALWAYS CONSIDER THESE CORE SECTIONS:

- Introduction
- Information We Collect
- How We Use Information
- Data Retention
- Data Security
- User Rights / Choices
- Changes to This Privacy Policy
- Contact Us

However, do not make unsupported factual claims.

For example, instead of claiming that the website uses
encryption, describe security generally without naming a
specific technical implementation unless one was provided.

OPTIONAL SECTIONS:

Analytics:
Include only when Analytics = YES.

Email Communications:
Include only when Emails = YES.

Advertising:
Include only when Ads = YES.

Payments:
Include only when Payments = YES.

Remarketing:
Include only when Remarketing = YES.

Third-Party Services:
Include only when providers were provided.

CCPA / CPRA:
Include only when CCPA / CPRA = YES.

GDPR:
Include only when GDPR = YES.

CalOPPA:
Include only when CalOPPA = YES.

Children's Privacy:
Include only when Children Under 13 = YES.

============================================================
CONTACT METHOD RULE
============================================================

The following contact methods are available:

${formatList(contactMethods)}

Use these methods naturally in the Contact Us section.

Do not invent contact details.

============================================================
FINAL INSTRUCTION
============================================================

Generate the complete Privacy Policy now.
`;

        console.log("\n========================================");
        console.log("🤖 SENDING DATA TO GEMINI");
        console.log("========================================");

        // ====================================================
        // CALL GEMINI
        // ====================================================

        const response =
            await generateWithRetry(prompt, 3);

        const policy =
            response?.text?.trim();

        // ====================================================
        // VALIDATE RESPONSE
        // ====================================================

        if (!policy) {

            console.error(
                "❌ Gemini returned an empty response."
            );

            return res.status(500).json({
                success: false,
                error: "Gemini returned an empty Privacy Policy.",
            });
        }

        // ====================================================
        // LOG SUCCESS
        // ====================================================

        console.log("\n========================================");
        console.log("✅ PRIVACY POLICY GENERATED");
        console.log("========================================");

        console.log(
            `Generated policy length: ${policy.length} characters`
        );

        // ====================================================
        // SEND TO FRONTEND
        // ====================================================

        return res.json({
            success: true,
            policy: policy,
        });

    } catch (error) {

        console.error("\n========================================");
        console.error("❌ GEMINI GENERATION ERROR");
        console.error("========================================");

        console.error(
            error?.message || error
        );

        const status =
            error?.status ||
            error?.code ||
            error?.error?.code;

        // ====================================================
        // ERROR RESPONSE
        // ====================================================

        if (status === 503) {

            return res.status(503).json({
                success: false,
                error:
                    "Gemini is temporarily experiencing high demand. Please try again in a few seconds.",
                code: "GEMINI_TEMPORARILY_UNAVAILABLE",
            });

        }

        if (status === 429) {

            return res.status(429).json({
                success: false,
                error:
                    "Gemini request limit reached. Please wait and try again.",
                code: "GEMINI_RATE_LIMIT",
            });

        }

        if (status === 401 || status === 403) {

            return res.status(500).json({
                success: false,
                error:
                    "Gemini API authentication failed. Check your GEMINI_API_KEY.",
                code: "GEMINI_AUTH_ERROR",
            });

        }

        if (status === 404) {

            return res.status(500).json({
                success: false,
                error:
                    `Gemini model "${MODEL_NAME}" was not found or is unavailable for this API project.`,
                code: "GEMINI_MODEL_NOT_FOUND",
            });

        }

        return res.status(500).json({
            success: false,
            error: "Failed to generate Privacy Policy.",
            code: "GENERATION_FAILED",
            details:
                error?.message || "Unknown server error",
        });
    }

});

// ============================================================
// SERVER START
// ============================================================

app.listen(PORT, "0.0.0.0", () => {

    console.log("");
    console.log("========================================");
    console.log("🚀 PrivacyGen Backend Started");
    console.log("========================================");
    console.log(`🌐 Server: http://localhost:${PORT}`);
    console.log(`🤖 Model: ${MODEL_NAME}`);
    console.log("🔑 Gemini API key: Loaded");
    console.log("========================================");
    console.log("");

});