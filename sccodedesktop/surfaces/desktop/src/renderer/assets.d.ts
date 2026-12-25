/** Stylesheets are bundled into the page's own CSS file. */
declare module '*.css';
/** Small pictures are bundled into the page's script, as an address of their own. */
declare module '*.png' {
  const source: string;
  export default source;
}
