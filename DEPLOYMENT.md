# PharmaBill Pro - Netlify Deployment Guide

This application is ready to be deployed to Netlify as a high-performance static site (SPA).

## Deployment Steps

1. **Connect to Netlify**: Push your code to a GitHub/GitLab/Bitbucket repository and connect it to Netlify.
2. **Build Settings**:
   - **Build Command**: `npm run build`
   - **Publish Directory**: `dist`
3. **Configurations**:
   - The `netlify.toml` file already handles the routing and environment setup.
   - The `_redirects` file ensures client-side paths work correctly.

## Environment Variables
If you use any Gemini AI features, add your `GEMINI_API_KEY` to the Netlify Site Settings -> Environment Variables.

## Features
- **Offline Support**: Uses browser localStorage for data persistence.
- **Excel Import**: Easily import medicine lists.
- **Printable Invoices**: Professional layout for thermal/A4 printers.
