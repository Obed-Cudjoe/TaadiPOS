declare const __APP_BUILD__: string;
/** When this copy of TaadiPOS was built (Ghana time = GMT). Shown so we can check a device is up to date. */
export const APP_BUILD: string = typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : "dev";
