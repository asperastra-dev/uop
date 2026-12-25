/** Made by scripts/licenses.mjs when it is loaded. */
declare module "virtual:licenses" {
  export interface Library {
    name: string;
    version: string;
    license: string;
    page: string;
    /** Places in `texts`. */
    texts: number[];
  }
  const licenses: { own: string; libraries: Library[]; texts: string[] };
  export default licenses;
}
