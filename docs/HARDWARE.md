# Nyumba printer setup

Nyumba uses the phone or computer's normal print system, so it is not tied to a printer brand. A printer must have a compatible driver, Android print service, or an app that accepts PDF documents. This supports compatible USB, Wi-Fi, network and Bluetooth printers; it does not promise a direct driver for every printer ever made.

On Android:
1. Connect the USB printer using the appropriate phone adapter, join the printer's Wi-Fi/network, or pair Bluetooth in the phone settings.
2. Enable the manufacturer's compatible print service where available.
3. In Nyumba, open More → Settings → Printer and receipt setup.
4. Choose A4, 58 mm or 80 mm as the default receipt paper.
5. Use Print a test page. Select the printer and matching paper size in Android's print dialog.
6. If the printer only works through its own app, use Share test PDF to a printer app. The app must support PDF printing.
7. Print an actual saved receipt after the test succeeds. Printing or sharing a receipt does not create another cash record.

On a computer, download the receipt PDF, open it in a PDF reader and select the installed printer driver. The website also supports the browser's Print / Save PDF action.

The supplied test PDFs say NOT A RENT RECEIPT and create no financial records. At actual size, the calibration square measures 20 mm by 20 mm. Check that text is readable, borders are not cut off and the selected roll width is correct. If the size is wrong, check the driver's scaling and paper settings.

Opening a print dialog does not prove that printing completed. Physical compatibility must be checked with your actual printer. No printer was connected for this release's tests.

Reference: Expo's official print API: https://docs.expo.dev/versions/latest/sdk/print/
