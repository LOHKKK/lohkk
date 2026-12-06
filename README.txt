FLIGHTDECK — GitHub Pages deployment

1. Create a PUBLIC GitHub repository named flightdeck.
2. Upload index.html and .nojekyll from this folder to the repository root.
3. Open repository Settings -> Pages.
4. Under Build and deployment choose "Deploy from a branch".
5. Select branch "main" and folder "/ (root)", then Save.
6. Wait for the Pages deployment to finish. The site URL will appear in Settings -> Pages.

Important:
- This package contains the current static prototype only.
- It does not contain AIRAC navigation data.
- Never put OAuth client secrets or private API tokens in index.html or a public repository.
- Google Maps and Foley Charts integrations still need their own correctly configured API/OAuth setup.
