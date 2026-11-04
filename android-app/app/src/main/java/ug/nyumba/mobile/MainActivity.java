package ug.nyumba.mobile;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.*;
import android.print.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.URL;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.json.JSONObject;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** The production website is the sole screen renderer. No copied native screen layouts. */
public final class MainActivity extends Activity {
    private static final int PICK_FILE=70, SAVE_FILE=71, MAX_DOWNLOAD=20*1024*1024;
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private final String origin=SitePolicy.PRODUCTION_ORIGIN;
    private LinearLayout root;
    private WebView web;
    private ValueCallback<Uri[]> upload;
    private byte[] pendingSave;
    private boolean loadFailed;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        workspace(state);
    }
    private int dp(int value){return (int)(getResources().getDisplayMetrics().density*value);}
    private void layout(){
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.rgb(246,247,244));
        root.setOnApplyWindowInsetsListener((v,insets)->{
            root.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;
        });
        setContentView(root);root.requestApplyInsets();
        appearance(false);
    }
    @SuppressWarnings("SetJavaScriptEnabled")
    private void workspace(Bundle state){
        if(web!=null){web.stopLoading();web.removeJavascriptInterface("NyumbaDevice");web.destroy();}
        layout();loadFailed=false;
        web=new WebView(this);web.setBackgroundColor(Color.rgb(246,247,244));
        root.addView(web,new LinearLayout.LayoutParams(-1,-1));
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if(Build.VERSION.SDK_INT>=26)settings.setSafeBrowsingEnabled(true);
        if(Build.VERSION.SDK_INT>=29)settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        if(Build.VERSION.SDK_INT>=33)settings.setAlgorithmicDarkeningAllowed(false);
        settings.setSupportMultipleWindows(true);settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUseWideViewPort(true);settings.setLoadWithOverviewMode(true);settings.setTextZoom(100);
        settings.setBuiltInZoomControls(true);settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString()+" NyumbaAndroid/1 SharedWebsite/0.8");
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.addJavascriptInterface(new DeviceBridge(),"NyumbaDevice");
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return navigate(request.getUrl().toString(),request.isForMainFrame()&&request.hasGesture());}
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){loadFailed=false;}
            @Override public void onPageFinished(WebView view,String url){
                CookieManager.getInstance().flush();
                if(!loadFailed&&SitePolicy.sameOrigin(url,origin)) installDeviceHooks(view);
            }
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){handler.cancel();connectionError("A secure connection could not be established. Please try again later.");}
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame())connectionError("Check your connection, then try again. Offline access must be prepared online on this device first. Do not clear app storage while entries are waiting to sync.");}
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response){if(request.isForMainFrame()&&response.getStatusCode()>=400)connectionError("Nyumba is temporarily unavailable. Please try again.");}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(!trustedPage()){callback.onReceiveValue(null);return true;}
                if(upload!=null)upload.onReceiveValue(null);upload=callback;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);pick.addCategory(Intent.CATEGORY_OPENABLE);pick.setType("*/*");
                pick.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","application/pdf","text/csv","application/json","text/plain","application/octet-stream"});
                try{startActivityForResult(pick,PICK_FILE);}catch(ActivityNotFoundException e){upload.onReceiveValue(null);upload=null;toast("No document picker is installed on this phone.");}return true;
            }
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean userGesture,android.os.Message result){
                if(!userGesture||!trustedPage())return false;
                WebView popup=new WebView(MainActivity.this);
                popup.setWebViewClient(new WebViewClient(){@Override public void onPageStarted(WebView child,String url,android.graphics.Bitmap icon){
                    if(!url.equals("about:blank")){if(!navigate(url,true)&&SitePolicy.sameOrigin(url,origin))web.loadUrl(url);child.stopLoading();child.destroy();}
                }});
                ((WebView.WebViewTransport)result.obj).setWebView(popup);result.sendToTarget();return true;
            }
        });
        web.setDownloadListener((url,agent,disposition,type,length)->{if(trustedPage())saveOrShare(url,type,false);});
        clearExpiredReceipts();
        if(state==null||web.restoreState(state)==null||!SitePolicy.sameOrigin(web.getUrl(),origin))web.loadUrl(origin+"/");
    }
    private boolean trustedPage(){return web!=null&&!loadFailed&&SitePolicy.sameOrigin(web.getUrl(),origin);}
    private void installDeviceHooks(WebView view){
        // Device integration only: do not alter HTML, CSS, typography, menus or page layouts.
        view.evaluateJavascript("(function(){if(window.__nyumbaDeviceHooks)return;window.__nyumbaDeviceHooks=true;window.print=function(){var a=document.querySelector('.receipt-tools a[href*=\"/pdf\"]');if(a)window.NyumbaDevice.printReceipt(a.href);};function theme(){window.NyumbaDevice.appearance(document.documentElement.dataset.theme==='dark');}theme();new MutationObserver(theme).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});})()",null);
    }
    public final class DeviceBridge {
        @JavascriptInterface public void saveOfflineBackup(String value){
            if(value==null||value.length()>MAX_DOWNLOAD){runOnUiThread(()->toast("The encrypted backup is too large."));return;}
            try{
                JSONObject data=new JSONObject(value);
                if(!"nyumba-offline-v1".equals(data.optString("format"))||data.optString("cipher").isEmpty()||data.optString("iv").isEmpty()||data.optString("salt").isEmpty())throw new IOException("Invalid backup");
                final byte[] bytes=value.getBytes(StandardCharsets.UTF_8);
                if(bytes.length>MAX_DOWNLOAD)throw new IOException("Backup too large");
                runOnUiThread(()->{if(trustedPage())offerSave(bytes,"application/json");});
            }catch(Exception error){runOnUiThread(()->toast("Unable to save this encrypted backup."));}
        }
        @JavascriptInterface public void printReceipt(String url){runOnUiThread(()->{if(trustedPage()&&SitePolicy.isPrintable(url,origin))saveOrShare(url,"application/pdf",true);});}
        @JavascriptInterface public void appearance(boolean dark){runOnUiThread(()->{if(trustedPage())MainActivity.this.appearance(dark);});}
    }
    private void appearance(boolean dark){
        int color=dark?Color.rgb(14,25,36):Color.rgb(246,247,244);
        getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);
        int flags=getWindow().getDecorView().getSystemUiVisibility();
        flags=dark?(flags&~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR):(flags|View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        if(Build.VERSION.SDK_INT>=26)flags=dark?(flags&~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR):(flags|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().getDecorView().setSystemUiVisibility(flags);
        if(root!=null)root.setBackgroundColor(color);
    }
    private void connectionError(String message){
        if(loadFailed||isFinishing())return;loadFailed=true;
        new AlertDialog.Builder(this).setTitle("Unable to open Nyumba").setMessage(message)
            .setCancelable(false).setPositiveButton("Try again",(d,w)->{loadFailed=false;if(web!=null)web.loadUrl(origin+"/");})
            .setNegativeButton("Close",(d,w)->finish()).show();
    }
    private boolean navigate(String url,boolean userGesture){
        if(SitePolicy.sameOrigin(url,origin)){
            if(SitePolicy.isDownload(url,origin)){if(trustedPage())saveOrShare(url,SitePolicy.mimeType(url),false);return true;}
            return false;
        }
        if(!userGesture)return true;
        Uri uri=Uri.parse(url);String scheme=uri.getScheme();
        if("https".equals(scheme)||"mailto".equals(scheme)||"tel".equals(scheme))new AlertDialog.Builder(this).setTitle("Open another app?")
            .setMessage("Open "+(uri.getHost()!=null?uri.getHost():scheme)+" outside Nyumba?").setPositiveButton("Open",(d,w)->{
                try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(ActivityNotFoundException e){toast("No suitable app is installed.");}
            }).setNegativeButton("Cancel",null).show();
        return true;
    }
    private void saveOrShare(String url,String type,boolean print){
        if(!SitePolicy.isDownload(url,origin)||(print&&!SitePolicy.isPrintable(url,origin))){toast("This download cannot open in Nyumba.");return;}
        final String cookie=CookieManager.getInstance().getCookie(url);
        final boolean receipt=Uri.parse(url).getPath().matches("/api/receipts/[\\w-]+/pdf");
        toast(print?"Preparing receipt for printing…":receipt?"Preparing receipt PDF…":"Preparing download…");
        network.execute(()->{
            try{
                byte[] bytes=download(url,cookie,MAX_DOWNLOAD);
                if(receipt||print){
                    if(bytes.length<5||!new String(bytes,0,5,StandardCharsets.US_ASCII).equals("%PDF-"))throw new IOException("Not a PDF");
                    File dir=new File(getCacheDir(),"receipts");if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Cannot prepare receipt");
                    File file=new File(dir,"receipt-"+UUID.randomUUID()+".pdf");try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
                    runOnUiThread(()->{if(isFinishing()||isDestroyed())return;if(print)printPdf(file);else sharePdf(file);});
                }else runOnUiThread(()->offerSave(bytes,type));
            }catch(Exception error){runOnUiThread(()->toast("Download failed. Check your connection and sign-in, then try again."));}
        });
    }
    private void sharePdf(File file){
        Uri content=Uri.parse("content://ug.nyumba.mobile.receipts/"+file.getName());
        Intent share=new Intent(Intent.ACTION_SEND);share.setType("application/pdf");share.putExtra(Intent.EXTRA_STREAM,content);
        share.setClipData(ClipData.newRawUri("Nyumba receipt",content));share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try{startActivity(Intent.createChooser(share,"Share receipt — choose WhatsApp and the tenant"));}catch(ActivityNotFoundException e){toast("Install an app that can receive PDF files.");}
    }
    private void printPdf(File file){
        try{((PrintManager)getSystemService(PRINT_SERVICE)).print("Nyumba receipt",new ReceiptPrintAdapter(file),ReceiptPrintAdapter.attributes(file));}
        catch(Exception e){toast("Unable to open printing. Share the PDF to your printer app instead.");}
    }
    private void offerSave(byte[] bytes,String type){
        String actualType=type,extension="";
        if(bytes.length>=5&&new String(bytes,0,5,StandardCharsets.US_ASCII).equals("%PDF-")){actualType="application/pdf";extension=".pdf";}
        else if(bytes.length>=8&&(bytes[0]&255)==137&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71){actualType="image/png";extension=".png";}
        else if(bytes.length>=3&&(bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255){actualType="image/jpeg";extension=".jpg";}
        else if("text/csv".equals(type))extension=".csv";
        else if("application/json".equals(type))extension=".json";
        pendingSave=bytes;Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT);save.addCategory(Intent.CATEGORY_OPENABLE);
        save.setType(actualType!=null?actualType:"application/octet-stream");save.putExtra(Intent.EXTRA_TITLE,"Nyumba-document"+extension);
        try{startActivityForResult(save,SAVE_FILE);}catch(ActivityNotFoundException e){pendingSave=null;toast("No file saving app is installed.");}
    }
    private static byte[] download(String value,String cookie,int max)throws Exception{
        if(!SitePolicy.isDownload(value,SitePolicy.PRODUCTION_ORIGIN))throw new IOException("Untrusted download");
        HttpURLConnection connection=(HttpURLConnection)new URL(value).openConnection();connection.setInstanceFollowRedirects(false);
        connection.setConnectTimeout(10000);connection.setReadTimeout(20000);if(cookie!=null)connection.setRequestProperty("Cookie",cookie);
        try{
            if(connection.getResponseCode()!=200)throw new IOException("Server did not return the requested file");
            if(connection.getContentLengthLong()>max)throw new IOException("File too large");
            try(InputStream input=connection.getInputStream();ByteArrayOutputStream output=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];int n,total=0;while((n=input.read(buffer))!=-1){total+=n;if(total>max)throw new IOException("File too large");output.write(buffer,0,n);}return output.toByteArray();
            }
        }finally{connection.disconnect();}
    }
    private void clearExpiredReceipts(){File[] files=new File(getCacheDir(),"receipts").listFiles();if(files!=null)for(File file:files)if(file.lastModified()<System.currentTimeMillis()-24*60*60*1000L)file.delete();}
    private void toast(String value){if(!isFinishing())Toast.makeText(this,value,Toast.LENGTH_LONG).show();}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK_FILE&&upload!=null){upload.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);upload=null;}
        if(request==SAVE_FILE){final byte[] bytes=pendingSave;pendingSave=null;if(result==RESULT_OK&&data!=null&&data.getData()!=null&&bytes!=null){final Uri target=data.getData();network.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(target)){if(out==null)throw new IOException();out.write(bytes);runOnUiThread(()->toast("File saved."));}catch(Exception error){runOnUiThread(()->toast("Unable to save the file. Please try again."));}});}}
    }
    @Override public void onBackPressed(){
        if(trustedPage())web.evaluateJavascript("(function(){var dialog=document.querySelector('[role=dialog]');if(dialog){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}var menu=document.querySelector('button[aria-label=\"Close menu\"]');if(menu){menu.click();return true;}return false;})()",closed->{if(!"true".equals(closed)){if(web!=null&&web.canGoBack())web.goBack();else MainActivity.super.onBackPressed();}});
        else super.onBackPressed();
    }
    @Override protected void onSaveInstanceState(Bundle state){if(trustedPage())web.saveState(state);super.onSaveInstanceState(state);}
    @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
    @Override protected void onDestroy(){if(upload!=null)upload.onReceiveValue(null);if(web!=null){web.removeJavascriptInterface("NyumbaDevice");web.destroy();}network.shutdownNow();super.onDestroy();}
}
