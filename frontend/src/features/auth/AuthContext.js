import { createContext } from "react";

/** @type {React.Context<import('./types').AuthContextValue|null>} */
export const AuthContext = createContext(null);
