The landing (another repository) keeps its own copy of these menus: it has no access to this folder.

To bring its copy up to date, from the repository root:

    node ui/scripts/sync-landing-menus.mjs <path to the landing's src/components/user-menus>

The script copies the shared files, turns the imports back into relative ones and writes the landing's
own checksum list. `accountLinks.ts` and `site.tsx` are the landing's own files and are not touched.
