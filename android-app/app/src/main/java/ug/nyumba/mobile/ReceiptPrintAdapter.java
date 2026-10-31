package ug.nyumba.mobile;

import android.graphics.pdf.PdfRenderer;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.*;
import java.io.*;

/** Sends the server-generated, unchanged PDF to Android's standard print services. */
public final class ReceiptPrintAdapter extends PrintDocumentAdapter {
    private final File file;
    public ReceiptPrintAdapter(File source){file=source;}
    public static PrintAttributes attributes(File source)throws IOException{
        try(ParcelFileDescriptor descriptor=ParcelFileDescriptor.open(source,ParcelFileDescriptor.MODE_READ_ONLY);PdfRenderer pdf=new PdfRenderer(descriptor);PdfRenderer.Page page=pdf.openPage(0)){
            int width=page.getWidth(),height=page.getHeight();
            int widthMils=Math.abs(width-164)<=1?2283:Math.abs(width-227)<=1?3150:(int)Math.ceil(width*1000.0/72);
            PrintAttributes.MediaSize paper=Math.abs(width-595)<=1&&Math.abs(height-842)<=1
                ? PrintAttributes.MediaSize.ISO_A4
                : new PrintAttributes.MediaSize("NYUMBA_RECEIPT","Nyumba receipt",widthMils,(int)Math.ceil(height*1000.0/72));
            return new PrintAttributes.Builder().setMediaSize(paper).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
        }
    }
    @Override public void onLayout(PrintAttributes oldAttributes,PrintAttributes newAttributes,CancellationSignal cancellation,LayoutResultCallback callback,Bundle extras){
        if(cancellation.isCanceled()){callback.onLayoutCancelled();return;}
        try(ParcelFileDescriptor descriptor=ParcelFileDescriptor.open(file,ParcelFileDescriptor.MODE_READ_ONLY);PdfRenderer pdf=new PdfRenderer(descriptor)){
            callback.onLayoutFinished(new PrintDocumentInfo.Builder("Nyumba-receipt.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(pdf.getPageCount()).build(),true);
        }catch(Exception e){callback.onLayoutFailed("Unable to prepare receipt PDF.");}
    }
    @Override public void onWrite(PageRange[] pages,ParcelFileDescriptor destination,CancellationSignal cancellation,WriteResultCallback callback){
        if(cancellation.isCanceled()){callback.onWriteCancelled();return;}
        try(InputStream input=new FileInputStream(file);OutputStream output=new FileOutputStream(destination.getFileDescriptor())){
            byte[] buffer=new byte[8192];int length;
            while((length=input.read(buffer))!=-1){if(cancellation.isCanceled()){callback.onWriteCancelled();return;}output.write(buffer,0,length);}
            callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
        }catch(Exception e){callback.onWriteFailed("Unable to print receipt PDF.");}
    }
}
