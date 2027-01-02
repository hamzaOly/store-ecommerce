# Showcase on GitHub Pages

A free public link to the storefront: https://hamzaoly.github.io/store-ecommerce/

It lives on the branch `claude/project-thread-542r40`, cut from `global`. Never merge it into `main`.

## What works

| Works | Does not work (needs the server) |
|---|---|
| Products, photos, categories, search, sorting, Arabic and English, dinars and dollars, and a cart kept in the visitor's browser | Sign-in, orders, PayPal, WhatsApp and the staff site. The visitor sees a page that says so, with a link to the code |

GitHub Pages serves files only, so `npm run build:demo` builds the same storefront with the answers of the API taken from a saved copy of the catalogue (`src/demo`). The normal build does not include this code.

## Put the products in, or update them

Start the store, then run this on the host from the root of this branch. It needs Python 3 and no packages:

```bash
python3 apps/storefront/scripts/export_demo.py
```

It reads only the public catalogue of `http://localhost:5173`, the same data a visitor sees, and writes `apps/storefront/demo`. To leave a product out, add `--skip <slug>`. Look at the photos before you commit them: the repository is public.

Commit and push `apps/storefront/demo`. The workflow `showcase.yml` runs the tests, builds and publishes.

## One-time GitHub settings

1. **Settings > Pages > Source:** GitHub Actions.
2. **Settings > Environments > github-pages > Deployment branches:** add `claude/project-thread-542r40`. Without it GitHub refuses to publish from a branch other than `main`.
