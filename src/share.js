// Share a bill or the daily report as a picture (WhatsApp or anything else on the phone).

// Turns an element on screen into a PNG file
export async function elementToFile(el, name) {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--card').trim() || '#ffffff';
  // a picture that can't load is left blank instead of failing the whole share
  const { toBlob } = await import('html-to-image'); // loaded only when someone shares
  const blob = await toBlob(el, { pixelRatio: 2, backgroundColor: bg, style: { margin: '0' }, imagePlaceholder: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });
  if (!blob) throw new Error('Could not make the picture');
  return new File([blob], name, { type: 'image/png' });
}

// Phone share menu with the picture; otherwise save it and open WhatsApp with the text
export async function sharePicture(file, text, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text, title }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
  return 'saved';
}
