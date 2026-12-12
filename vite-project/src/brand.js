// Who makes and owns VETFLOW. Change these to rebrand the whole app.
export const BRAND = {
  product: 'CN',
  owner: 'CN',                     // short mark shown next to the product name
  ownerFull: 'CN',                 // full company name for footers and documents
  since: 2026,
};
export const byLine = BRAND.product === BRAND.owner ? BRAND.product : `${BRAND.product} by ${BRAND.owner}`;
