export const SEED = [
  {
    name: 'Support Agent — Refunds & Billing',
    description: 'RAG answers for refund, invoice and subscription questions from help-center articles.',
    tags: 'rag,support,billing',
    cases: [
      { question: 'How long do refunds take to reach my bank?', expectedAnswer: 'Refunds are issued within 5 business days and may take another 3-5 days to appear depending on your bank.', candidateAnswer: 'Refunds are issued within 5 business days and can take 3-5 more days to appear depending on your bank [1].', retrievedContext: 'Refund policy: approved refunds are issued within 5 business days. Banks may take an additional 3-5 days to post the credit.' },
      { question: 'Can I get an invoice with my company tax ID?', expectedAnswer: 'Yes, add your tax ID under Settings > Billing > Tax information and re-download the invoice.', candidateAnswer: 'Yes — add the tax ID in Settings, Billing, Tax information, then download the invoice again [1].', retrievedContext: 'Invoices include a tax ID when it is saved under Settings > Billing > Tax information. Re-download the invoice after saving.' },
      { question: 'What happens if I cancel mid-cycle?', expectedAnswer: 'You keep access until the end of the current billing period and are not charged again.', candidateAnswer: 'You lose access immediately and get a prorated refund.', retrievedContext: 'Cancelling stops renewal. Access continues until the end of the current billing period; no prorated refunds are offered.' },
    ],
  },
  {
    name: 'Coding Agent — Repo Q&A',
    description: 'Answers about a codebase grounded in retrieved files and docs.',
    tags: 'agents,coding,rag',
    cases: [
      { question: 'Where is authentication middleware defined?', expectedAnswer: 'Authentication middleware is defined in src/middleware/auth.ts and applied in src/app.ts.', candidateAnswer: 'It is defined in src/middleware/auth.ts and wired up in src/app.ts [1].', retrievedContext: 'src/middleware/auth.ts exports requireAuth. src/app.ts applies requireAuth to /api routes.' },
      { question: 'How do I run the test suite?', expectedAnswer: 'Run npm test, which executes Vitest in run mode.', candidateAnswer: 'Run npm test to execute the Vitest suite [1].', retrievedContext: 'package.json scripts: "test": "vitest run".' },
      { question: 'Which database does the service use?', expectedAnswer: 'The service uses PostgreSQL via the pg driver.', candidateAnswer: 'It uses MongoDB with Mongoose.', retrievedContext: 'Dependencies include pg. DATABASE_URL points to a PostgreSQL instance.' },
    ],
  },
  {
    name: 'Sales Copilot — Product Facts',
    description: 'Product/pricing answers that must cite the pricing page context.',
    tags: 'sales,copilot,grounding',
    cases: [
      { question: 'Does the Pro plan include SSO?', expectedAnswer: 'SSO/SAML is available on the Enterprise plan, not Pro.', candidateAnswer: 'SSO and SAML are Enterprise-only features, not included in Pro [1].', retrievedContext: 'Pricing: Pro includes roles and audit log. Enterprise adds SSO/SAML and SCIM.' },
      { question: 'Is there a free trial?', expectedAnswer: 'Yes, a 14-day free trial with no credit card required.', candidateAnswer: 'Yes, you get a 14-day free trial and no credit card is required [1].', retrievedContext: 'Start a 14-day free trial. No credit card required.' },
    ],
  },
];
