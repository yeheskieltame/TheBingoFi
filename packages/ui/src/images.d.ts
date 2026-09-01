declare module "*.webp" {
  const src: import("next/image").StaticImageData;
  export default src;
}
declare module "*.svg" {
  const src: import("next/image").StaticImageData;
  export default src;
}
