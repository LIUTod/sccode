/** Talking to model services: a connection becomes the kernel's model, which answers or fails honestly. */

export { connect, DEFAULT_RETRY, forgetAnswered, keepsReading, modelOf, refusedBy, takesPictures, withoutKey, type Connected, type Connection, type RetryPolicy } from './connect.ts';
export { noteSystemResume } from './wire/idle-iterator.ts';
export { LEVELS, levelsOf, nearestOf, standardOf, waysByName, waysIn, type ThinkingEffort, type ThinkingWays } from './wire/thinking.ts';
export { addressFor, CATALOG_URL, readCatalog, trimCatalog, type CatalogModel, type CatalogProtocol, type CatalogProvider } from './catalog.ts';
export { shippedCatalog, type KeptCatalog } from './shipped.ts';
export { PICTURE_BYTES } from './pictures.ts';
export { webSearchOf, type WebFound, type WebSearch, type WebSearched } from './web-search.ts';
