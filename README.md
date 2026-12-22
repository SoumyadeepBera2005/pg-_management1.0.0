# UpKeep

This workspace contains the supplied UpKeep HTML reference, a React/Vite development entry point, and the existing Express/MySQL API source.

## Local development

1. Install backend dependencies with `npm --prefix backend install`.
2. Install frontend dependencies with `npm --prefix client install`.
3. Set the local values in `backend/.env` (or copy `.env.example` and fill it in).
4. Initialize the MySQL schema with `npm run db:init`.
5. Start the API with `npm run dev:server` and the frontend with `npm run dev:client` in separate terminals.
6. Open `http://localhost:5173`.

The Vite development server forwards `/api` requests to `http://localhost:5000`.

## Current implementation boundary

The React entry displays the original HTML in an iframe to preserve its design. Community token creation and login use the Express API and MySQL. Shared bills split the total across all members; individual bills charge each member the full amount. Only the Admin can add, edit, or delete bills, and any payment locks editing and deletion. Bill and task creation, shared lists, and notification polling use the API as well. Each member can enable phone push alerts from the Notifications panel; the browser must grant notification permission. Existing tokens created by the earlier browser-only flow are not in MySQL, so create and share a new token after this change. Other management screens still need API integration.
