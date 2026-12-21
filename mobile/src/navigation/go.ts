import { router, type Href } from 'expo-router';

/**
 * Open a page by its address. Pages have the same addresses as on the website, so a link in a notification
 * works in both. Those links arrive as plain text, which is why this takes a string.
 */
export const go = (to: string) => router.push(to as Href);

/** Leave a page for the one before it, or for the start when it was opened from a link. */
export const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
