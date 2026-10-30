package ug.nyumba.mobile;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;

/** Read-only, temporary PDF grants. No tenant documents or database paths are exposed. */
public final class ReceiptProvider extends ContentProvider {
    @Override public boolean onCreate() { return true; }
    private File receipt(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (!"ug.nyumba.mobile.receipts".equals(uri.getAuthority()) ||
            !"content".equals(uri.getScheme()) || uri.getPathSegments().size() != 1 ||
            name == null || !name.matches("receipt-[a-f0-9-]{36}\\.pdf"))
            throw new FileNotFoundException("Receipt not found");
        File file = new File(new File(getContext().getCacheDir(), "receipts"), name);
        if (!file.isFile()) throw new FileNotFoundException("Receipt expired; share it again from Nyumba");
        return file;
    }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("Read only");
        return ParcelFileDescriptor.open(receipt(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }
    @Override public String getType(Uri uri) { return "application/pdf"; }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String order) {
        try {
            File file = receipt(uri);
            String[] columns = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor result = new MatrixCursor(columns);
            Object[] values = new Object[columns.length];
            for (int i=0;i<columns.length;i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) values[i]="Nyumba-receipt.pdf";
                else if (OpenableColumns.SIZE.equals(columns[i])) values[i]=file.length();
            }
            result.addRow(values);
            return result;
        } catch (FileNotFoundException error) { return null; }
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException("Read only"); }
    @Override public int delete(Uri uri, String selection, String[] args) { throw new UnsupportedOperationException("Read only"); }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { throw new UnsupportedOperationException("Read only"); }
}
