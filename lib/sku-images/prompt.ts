import { isLegacyInput, type SkuInput, type SkuVariant, type SkuWorkflow } from './types';

/** Approved local POC direction, 2026-10-12. Unified scene; no protected image patches. */
export function skuPrompt(
  row: SkuInput,
  variant: SkuVariant,
  hasHalalLogo: boolean,
  workflow: SkuWorkflow = 'excel_legacy'
): string {
  if (workflow === 'photo_only' && !isLegacyInput(row)) {
    return [
      'Create a professional square 1:1 e-commerce product listing image for Hommly using the provided original product photo as the authoritative product reference.',
      `BATCH THEME: ${row.theme.trim() || 'Warm Neutral'}`,
      `EXISTING NAME STICKER TEXT: ${row.nameStickerText}`,
      'Preserve the actual product exactly as shown in the source photo, including its shape, size proportions, colours, packaging, printed text, branding, greeting card artwork, gift contents, ribbons and existing name sticker.',
      'Do not redesign, replace, remove or add any product items.',
      'Create a warm, professional, clean and premium commercial product photography background that complements the batch theme.',
      'The theme should influence only the background, lighting and subtle decorative styling, never the actual product.',
      'Locate the existing name sticker using the supplied sticker text. Preserve the original sticker location, size, appearance and exact text.',
      'Place a clear and compact annotation near the existing name sticker, with a subtle pointer indicating its actual location.',
      'Use this exact annotation: Choose “Name Sticker” to personalise your name here. Without a Name Sticker, this area is left blank.',
      'Ensure the annotation is readable, does not cover the product and does not overlap important product details.',
      'Use the official Hommly logo in the top-left corner. Preserve its original appearance.',
      'Do not add a separate Halal logo, certification badge, price, promotional slogan or additional marketing text.',
      row.notes ? `Additional guidance: ${row.notes}` : 'Do not add extra decorative products, props or unrelated text.',
      'Keep the product as the main visual focus.',
      'Final output: a polished, realistic, warm and professional square e-commerce SKU image suitable for Shopee, Lazada, TikTok Shop and Shopify.',
      'No watermarks: subtle hommly.sg marks are added by the server after generation.',
    ].join(' ');
  }

  const legacyRow = row;
  if (!isLegacyInput(legacyRow)) {
    throw new Error('Legacy prompt requested for a photo-only input.');
  }
  const item = legacyRow.itemType || (/badge/i.test(legacyRow.productName) ? 'Enamel Badge with Christmas Gift Card' : legacyRow.productName);
  const sticker = variant === 'with-sticker'
    ? `Keep the physical adhesive name sticker, its original wording and flat paper appearance. Integrate ONE attractive modern callout with a curved arrow pointing to that sticker. Exact text: "Customize your name here" and "Maximum ${legacyRow.stickerLimit} characters". Use modern rounded sans-serif, bold main text, readable secondary text, minimum 26-pixel equivalent at 1024 resolution. Do not obscure the product or use tiny generic bubbles.`
    : 'Remove ONLY the entire physical adhesive name sticker (such as From Alex), including paper, edges, name text and sticker shadow. Seamlessly reconstruct underlying card paper and artwork. Preserve badge lettering and printed card slogans. Remove customization callouts, arrows and character-limit text. Keep the same styled scene and framing from the input image.';
  return [
    'Art-direct a finished premium MODERN, ATTRACTIVE, ECOMMERCE-READY square product listing as ONE unified image. Extract the real physical card and attached product from its original surroundings. Remove ALL hand, laptop, desk, cables and original background remnants. Do not paste a rectangular original-photo patch.',
    'Use cohesive product-first hierarchy, natural studio lighting, believable perspective and contact shadows, coordinated color temperature, balanced negative space and mobile-readable modern sans-serif typography. Keep recognizable card artwork, attached product design, quantity, materials and lettering faithful. Allow natural lighting adjustments to make the whole scene coherent. No collage seams, split panels, letterbox strips, vintage typography, clutter or duplicated labels.',
    'For Christmas use a refined warm ivory surface, restrained evergreen and red/gold accents, and soft distant fairy-light bokeh. Avoid oversaturated yellow lighting and crowded glitter. For other themes use appropriate surrounding props. Keep the full card and attached item visible.',
    `Theme: ${legacyRow.theme}. Product: ${legacyRow.productName || legacyRow.itemType}. Do not invent a product name. Integrate ONE readable contemporary product caption exactly "${item}" into the surrounding scene, outside the card.`,
    `Additional guidance: ${legacyRow.notes}`,
    sticker,
    'The second reference image is the official Hommly logo. Use ONLY that logo at the top left, about 18–22% of image width, ignoring empty padding. Preserve spelling and identifying design. No invented brands, duplicate logos or tiny pasted white-square logo. Integrate branding into the finished overall composition.',
    legacyRow.halal && hasHalalLogo ? 'The third reference is the supplied halal mark. Integrate it clearly at the top right.' : 'Do not add halal marks or wording.',
    'Final priority: one cohesive modern commercially usable edge-to-edge square image. All scene design and listing graphics must be generated together, not reserved for later overlays. No watermarks: subtle hommly.sg marks are added by the server after generation.',
  ].join(' ');
}
