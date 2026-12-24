# Publishing and updating the website on Hostinger

The site is a Node.js application (Express + MySQL). The current source is ready for a Node.js deployment on `paxsy.org`.

## GitHub deployment
1. The repository is `aiv-tmc/paxsy.org`, branch `main`.
2. In hPanel open **Websites > paxsy.org > Deployments** and choose the Node.js application deployment.
3. Select **Redeploy** using the latest commit from the connected GitHub repository.
4. Use entry file `server/app.js`, Node.js 22 or newer, and npm. Do not upload `.env`, `node_modules`, or database files.
5. Keep the database variables on the server: `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD`. Also keep `NODE_ENV=production`, `APP_BASE_URL=https://paxsy.org`, and `TRUST_PROXY=1`.
6. Confirm the runtime log contains `Paxsy website listening` and open `https://paxsy.org/healthz` to verify the app.

## Database and uploads
Posts, accounts, sessions and moderation records are stored in MySQL. Uploaded images are stored outside the application folder so they survive redeployments. Never commit the server `.env` file.
