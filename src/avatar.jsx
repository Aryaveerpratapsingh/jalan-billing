// Round profile picture: the photo if there is one, otherwise the first letter of the name
export default function Avatar({ name, url, className = '' }) {
  const letter = String(name || '?').trim().slice(0, 1).toUpperCase() || '?';
  return url
    ? <span className={'who-avatar has-photo ' + className}><img src={url} alt="" loading="lazy" /></span>
    : <span className={'who-avatar ' + className}>{letter}</span>;
}

// Shrinks a chosen photo to a 256×256 square JPEG on the phone (small and fast to load)
export async function squarePhoto(file, size = 256) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a photo');
  const img = await new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read that photo'));
    i.src = URL.createObjectURL(file);
  });
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  const c = document.createElement('canvas'); c.width = size; c.height = size;
  const g = c.getContext('2d');
  g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
  URL.revokeObjectURL(img.src);
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Could not make the photo');
  return blob;
}
