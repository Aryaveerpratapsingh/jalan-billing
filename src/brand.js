// Jalan brand assets (logo from the JFM Brand Kit in Google Drive)
import logo from './assets/jalan-logo.png';

export const LOGO = logo;

// A colour stripe per product family, so staff find items faster at a busy counter
export function productFamily(name) {
  const n = (name || '').toLowerCase();
  if (n.includes('besan')) return 'besan';
  if (n.includes('lal gh')) return 'lalghora';
  if (n.includes('sattu')) return 'sattu';
  if (n.includes('maida') || n.includes('sooji') || n.includes('suji') || n.includes('atta')) return 'flour';
  if (n.includes('dhokla') || n.includes('mix')) return 'mix';
  return 'other';
}
