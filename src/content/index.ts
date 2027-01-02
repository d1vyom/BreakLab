import { decodeCatalog } from "./decode";

export * from "./decode";

const files = import.meta.glob<string>("../../labs/*/*.{json,js}", {
  eager: true,
  query: "?raw",
  import: "default",
});
export const catalog = decodeCatalog(files);
export const cart = catalog.find((l) => l.id === "vanishing-cart")!;
