# Current Verification Notes

- Mobile gallery rendering now confirms that the key-information card uses a dedicated full-width label row, followed by a separate value-and-copy row in two-column cards.
- The owner workspace remains responsive on a 390×844 viewport and the Google Drive publishing control remains accessible.
- The Google Drive quota preflight route returns `409` and `X-CHYAKO-Download-Status: google-drive-unavailable` locally, preventing the system from downloading the provider's HTML quota page as an IPA.
