// Where the app finds JFM's database.
// The publishable key is MEANT to be inside the app: it only lets the app
// knock on the door. The database rules decide what each login can do.
// NEVER put the secret / service_role key here.
export const SUPABASE_URL = 'https://mjqhvmmrynvhrxfponua.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_CWIJGPbpkDvzcsl_lRtIww_ZTIluVM1';

// Shop details printed on the bill (from the JFM Brand Kit master info).
// GSTIN / FSSAI are left off until the CMA decides the bill format.
export const SHOP = {
  name: 'Jalan Flour Mills',
  nameHi: 'जालान फ्लोर मिल्स',
  address: 'West Market Road, Upper Bazar, Ranchi 834001',
  phone: '0651 220 8886',
  tagline: 'pure goodness, always',
  since: 'Since 1949',
};
