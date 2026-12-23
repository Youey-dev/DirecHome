/**
 * Older photos were saved with their file name as the caption ("IMG_2231", "20261103_142210").
 * Buyers shouldn't see those, so only captions that read like words are shown.
 */
export function photoCaption(caption: string | null | undefined): string | null {
  const text = (caption ?? '').trim();
  if (!text) return null;
  if (/^(img|dsc|dscn|dscf|pxl|vid|mvimg|image|photo|screenshot|screen shot|whatsapp|received|fb_img|unnamed)\b|^(img|dsc|pxl|mvimg|fb_img)_/i.test(text)) return null;
  const letters = text.replace(/[^a-zA-ZÀ-ÿ]/g, '').length;
  // Mostly digits, or one long run of letters and numbers (a random file name)
  if (letters < text.replace(/\s/g, '').length / 2) return null;
  if (!/\s/.test(text) && /\d/.test(text)) return null;
  return text;
}
