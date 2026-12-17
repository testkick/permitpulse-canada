// The stakeholder fields the UI sees (one place, so list/detail/enrich/edit responses match)
export const STAKEHOLDER_PUBLIC = `s.id, s.company_name, s.contact_name, s.role, s.phone, s.email, s.website,
  s.enrichment_status, s.enriched_at, s.enrichment_source, s.confidence_score, s.linkedin_url, s.domain,
  s.business_address, s.contacts_json, s.manual_fields`;

export function publicStakeholder(s: any) {
  if (!s) return s;
  const { id, company_name, contact_name, role, phone, email, website, enrichment_status, enriched_at, enrichment_source,
    confidence_score, linkedin_url, domain, business_address, contacts_json, manual_fields } = s;
  return { id, company_name, contact_name, role, phone, email, website, enrichment_status, enriched_at, enrichment_source,
    confidence_score, linkedin_url, domain, business_address, contacts_json, manual_fields };
}
