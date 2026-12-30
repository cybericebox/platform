import {createContext, useContext} from "react";

// The sign-in hint cookie as the server read it. It grants nothing: it only says what to draw while the person loads.
// With it, a page holds back what a signed-in person would not be shown; without it, a visitor is taken for a guest and
// the page comes with everything a guest reads.
export const SignedInHint = createContext(false);
export const useSignedInHint = () => useContext(SignedInHint);
