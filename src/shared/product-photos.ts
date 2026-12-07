import type { Asset, AssetImage } from "./ipc";

export const MOST_PRODUCT_PHOTOS = 4;

const swappedToItsCutout = (image: AssetImage) =>
  Boolean(image.original && image.cutout && image.cutout.file === image.file);

export const productPhotoFile = (image: AssetImage) =>
  swappedToItsCutout(image) && image.original ? image.original.file : image.file;

export const productPhotos = (product: Pick<Asset, "images">): AssetImage[] => {
  const originals = product.images.filter((image) => image.origin !== "ai");
  return (originals.length ? originals : product.images).slice(0, MOST_PRODUCT_PHOTOS);
};

export const productPhotoFiles = (product: Pick<Asset, "images">): string[] =>
  productPhotos(product).map(productPhotoFile);
