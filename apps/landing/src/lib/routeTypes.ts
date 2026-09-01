/**
 * Props shared by every route segment under `app/[locale]`. It lives here
 * rather than in the layout because Next's TypeScript plugin rejects exports
 * other than the documented ones from `layout.tsx` / `page.tsx`.
 *
 * `locale` is typed as `string` on purpose: the value comes off the URL, so
 * each route narrows it with `isLocale` before using it.
 */
export type LocaleParams = { readonly params: Promise<{ readonly locale: string }> };
