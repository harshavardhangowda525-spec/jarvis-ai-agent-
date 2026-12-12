/** The standard terms & conditions on every quotation (PDF) and on its portal proposal. */
export function quoteTerms(companyName: string, valid: string): string[] {
  const co = companyName || "We";
  return [
    `Validity: this quotation is valid until ${valid}. After that, prices and timelines may change.`,
    "Scope: only the services and deliverables listed above are included. Anything outside this scope is quoted and billed separately.",
    "Third-party charges not listed above are not included: domain, hosting, paid plugins/themes, app-store fees, SMS/WhatsApp/email API costs, payment-gateway fees, stock media and ad spend are billed at actuals or paid directly by the client.",
    "Renewals: domain and hosting listed above cover only the period stated. Renewals are billed at the provider's renewal price at that time.",
    "Payment: 50% advance to start the work, balance before final handover / go-live, unless agreed otherwise in writing. Work starts only after the advance is received.",
    "Taxes: no GST is added to the prices in this quotation.",
    "Content & approvals: the client provides content (text, images, logos, logins) on time. Delays in content or approvals extend the timeline by the same period.",
    "Revisions: up to 2 rounds of revisions per deliverable are included. Further changes or new features are billed as a change request.",
    "Timelines: delivery dates are estimates from the day the advance and all content are received.",
    "Ownership: full rights to the final deliverables pass to the client once the full payment is received. Third-party assets stay under their own licences.",
    `Portfolio: ${co === "We" ? "we" : co} may show the finished work in its portfolio unless the client asks otherwise in writing.`,
    "Maintenance & support: support after handover is limited to fixing defects in delivered work for 15 days; ongoing maintenance is a separate plan.",
    "Cancellation: the advance is non-refundable once work has started. Work completed up to cancellation is billed pro rata.",
    "Liability: liability is limited to the amount paid for this quotation. We are not liable for third-party service outages, data loss on client-managed systems or indirect losses.",
    "Confidentiality: both parties keep each other's business information confidential.",
    "Disputes are subject to the jurisdiction of the courts where the service provider is registered.",
  ];
}
