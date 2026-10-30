package ug.nyumba.mobile;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.print.PrintManager;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.URI;
import java.net.URL;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.JSONObject;

/** Online Android client. Financial writes and authentication stay on the Nyumba backend. */
public final class MainActivity extends Activity {
    private static final int PICK_FILE=70, SAVE_FILE=71;
    private static final int MAX_DOWNLOAD=20*1024*1024;
    private static final int NAVY=Color.rgb(18,56,63), TEAL=Color.rgb(22,125,120);
    private final ExecutorService network=Executors.newSingleThreadExecutor();
    private SharedPreferences preferences;
    private LinearLayout root;
    private WebView web;
    private TextView site;
    private ProgressBar progress;
    private String origin="";
    private ValueCallback<Uri[]> upload;
    private byte[] pendingSave;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        preferences=getSharedPreferences("nyumba",MODE_PRIVATE);
        origin=preferences.getString("origin","");
        if(origin.isEmpty()) setup(); else workspace();
    }
    private int dp(int value){return (int)(getResources().getDisplayMetrics().density*value);}
    private TextView text(String value,int size,int color){TextView t=new TextView(this);t.setText(value);t.setTextSize(size);t.setTextColor(color);t.setPadding(0,dp(8),0,dp(8));return t;}
    private Button button(String value){Button b=new Button(this);b.setText(value);b.setAllCaps(false);return b;}
    private void layout(){
        root=new LinearLayout(this);root.setOrientation(LinearLayout.VERTICAL);root.setBackgroundColor(Color.rgb(246,249,247));
        root.setOnApplyWindowInsetsListener((v,insets)->{
            root.setPadding(insets.getSystemWindowInsetLeft(),insets.getSystemWindowInsetTop(),insets.getSystemWindowInsetRight(),insets.getSystemWindowInsetBottom());return insets;
        });
        setContentView(root);root.requestApplyInsets();
    }
    private void setup(){
        if(web!=null){web.stopLoading();web.destroy();web=null;}
        layout();
        ScrollView scroll=new ScrollView(this);LinearLayout panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);panel.setPadding(dp(24),dp(35),dp(24),dp(24));scroll.addView(panel);root.addView(scroll);
        panel.addView(text("Nyumba",36,NAVY));
        panel.addView(text("Your properties. Your peace of mind.",17,TEAL));
        panel.addView(text("Connect your phone",25,NAVY));
        panel.addView(text("Enter your landlord’s Nyumba website address. You can install this preview now and connect after Nyumba is hosted online.",16,NAVY));
        EditText address=new EditText(this);address.setSingleLine(true);address.setInputType(android.text.InputType.TYPE_CLASS_TEXT|android.text.InputType.TYPE_TEXT_VARIATION_URI);address.setHint("https://your-nyumba-website.com");address.setText(origin);address.setContentDescription("Nyumba website address");panel.addView(address);
        TextView status=text("",15,TEAL);Button connect=button("Connect to Nyumba");panel.addView(connect);panel.addView(status);
        panel.addView(text("Use the address provided by your Nyumba administrator. The Desktop address 127.0.0.1 cannot connect your phone to your computer.",14,NAVY));
        panel.addView(text("Receipts stay in English. Share the actual PDF through WhatsApp’s share menu, choose the tenant and press Send. No WhatsApp API is used.",14,NAVY));
        connect.setOnClickListener(v->{
            final String next;
            try{next=normalOrigin(address.getText().toString());}catch(Exception e){status.setText(e.getMessage());return;}
            connect.setEnabled(false);status.setText("Checking your Nyumba website…");
            network.execute(()->{
                try{
                    byte[] bytes=download(next+"/api/health",next,null,65536);
                    JSONObject health=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
                    if(!"Nyumba".equals(health.optString("service")))throw new IOException("This address did not identify itself as Nyumba.");
                    runOnUiThread(()->{
                        if(!origin.equals(next)) {
                            CookieManager.getInstance().removeAllCookies(removed->{finishConnection(next);});
                            WebStorage.getInstance().deleteAllData();
                        } else finishConnection(next);
                    });
                }catch(Exception error){runOnUiThread(()->{connect.setEnabled(true);status.setText("Could not connect. Check the HTTPS address and internet connection, then try again.");});}
            });
        });
        if(!origin.isEmpty()){Button cancel=button("Back to Nyumba");cancel.setOnClickListener(v->workspace());panel.addView(cancel);}
    }
    private void finishConnection(String next){origin=next;preferences.edit().putString("origin",next).apply();workspace();}
    private static String normalOrigin(String value)throws Exception{
        return SitePolicy.normalOrigin(value);
    }
    private static boolean sameOrigin(String url,String expected){
        return SitePolicy.sameOrigin(url,expected);
    }
    @SuppressWarnings("SetJavaScriptEnabled")
    private void workspace(){
        if(web!=null){web.destroy();web=null;}
        layout();
        LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(12),dp(3),dp(6),dp(3));bar.setBackgroundColor(NAVY);
        TextView brand=text("Nyumba",22,Color.WHITE);bar.addView(brand,new LinearLayout.LayoutParams(0,dp(50),1));
        Button refresh=button("Refresh"),menu=button("More");bar.addView(refresh);bar.addView(menu);root.addView(bar);
        site=text(Uri.parse(origin).getAuthority(),12,TEAL);site.setPadding(dp(12),0,dp(12),0);root.addView(site);
        progress=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);progress.setMax(100);root.addView(progress,new LinearLayout.LayoutParams(-1,dp(3)));
        web=new WebView(this);root.addView(web,new LinearLayout.LayoutParams(-1,0,1));
        WebSettings settings=web.getSettings();settings.setJavaScriptEnabled(true);settings.setDomStorageEnabled(true);settings.setAllowFileAccess(false);settings.setAllowContentAccess(true);settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);settings.setSafeBrowsingEnabled(true);settings.setSupportMultipleWindows(true);
        settings.setUserAgentString(settings.getUserAgentString()+" NyumbaAndroid/1");
        CookieManager.getInstance().setAcceptCookie(true);CookieManager.getInstance().setAcceptThirdPartyCookies(web,false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return navigate(request.getUrl().toString());}
            @Override public void onPageFinished(WebView view,String url){CookieManager.getInstance().flush();progress.setVisibility(View.GONE);}
            @Override public void onReceivedSslError(WebView view,SslErrorHandler handler,SslError error){handler.cancel();toast("Secure connection failed. Ask your administrator to check the website certificate.");}
            @Override public void onReceivedError(WebView view,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame())toast("Unable to load Nyumba. Check your internet connection and tap Refresh. Unsaved entries may need to be resumed.");}
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response){if(request.isForMainFrame()&&response.getStatusCode()>=500)toast("Nyumba is temporarily unavailable. Please try again.");}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public void onProgressChanged(WebView view,int value){progress.setVisibility(value==100?View.GONE:View.VISIBLE);progress.setProgress(value);}
            @Override public boolean onShowFileChooser(WebView view,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(upload!=null)upload.onReceiveValue(null);upload=callback;
                Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT);pick.addCategory(Intent.CATEGORY_OPENABLE);pick.setType("*/*");pick.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","application/pdf"});
                try{startActivityForResult(pick,PICK_FILE);}catch(ActivityNotFoundException e){upload.onReceiveValue(null);upload=null;toast("No document picker is installed on this phone.");}return true;
            }
            @Override public boolean onCreateWindow(WebView view,boolean dialog,boolean userGesture,android.os.Message result){
                if(!userGesture)return false;
                WebView popup=new WebView(MainActivity.this);
                popup.setWebViewClient(new WebViewClient(){@Override public void onPageStarted(WebView child,String url,android.graphics.Bitmap icon){
                    if(!url.equals("about:blank")){if(!navigate(url)&&sameOrigin(url,origin))web.loadUrl(url);child.stopLoading();child.destroy();}
                }});
                ((WebView.WebViewTransport)result.obj).setWebView(popup);result.sendToTarget();return true;
            }
        });
        web.setDownloadListener((url,agent,disposition,type,length)->saveOrShare(url,type));
        refresh.setOnClickListener(v->web.reload());
        menu.setOnClickListener(v->{PopupMenu options=new PopupMenu(this,menu);options.getMenu().add("Change website");options.getMenu().add("Print this page");options.getMenu().add("About Nyumba");options.setOnMenuItemClickListener(item->{
            switch(item.getTitle().toString()){
                case "Change website":new AlertDialog.Builder(this).setTitle("Change Nyumba website?").setMessage("Save or discard any open rent entry before changing websites. Connecting a different website clears the previous sign-in on this phone.").setPositiveButton("Continue",(d,w)->setup()).setNegativeButton("Cancel",null).show();break;
                case "Print this page":((PrintManager)getSystemService(PRINT_SERVICE)).print("Nyumba",web.createPrintDocumentAdapter("Nyumba"),null);break;
                default:new AlertDialog.Builder(this).setTitle("Nyumba preview 0.1.0").setMessage("Android client for manually recorded rent. Requires your hosted Nyumba service and an internet connection. There are no offline financial writes or automatic WhatsApp messages. To share a receipt, tap Download PDF and select WhatsApp in Android’s share menu.").setPositiveButton("OK",null).show();
            }return true;});options.show();});
        clearExpiredReceipts();web.loadUrl(origin+"/");
    }
    private boolean navigate(String url){
        if(sameOrigin(url,origin)){
            String path=Uri.parse(url).getPath();
            if(path!=null&&(path.matches("/api/receipts/[\\w-]+/pdf")||path.matches("/api/documents/[\\w-]+")||path.equals("/api/reports/pdf")||path.equals("/api/reports/csv")||path.equals("/api/account/export"))){saveOrShare(url,path.endsWith("/pdf")?"application/pdf":path.endsWith("/csv")?"text/csv":path.equals("/api/account/export")?"application/json":"application/octet-stream");return true;}
            return false;
        }
        Uri uri=Uri.parse(url);String scheme=uri.getScheme();
        if("https".equals(scheme)||"mailto".equals(scheme)||"tel".equals(scheme))new AlertDialog.Builder(this).setTitle("Open another app?").setMessage("Open "+(uri.getHost()!=null?uri.getHost():scheme)+" outside Nyumba?").setPositiveButton("Open",(d,w)->{try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(ActivityNotFoundException e){toast("No suitable app is installed.");}}).setNegativeButton("Cancel",null).show();
        else toast("This link cannot open inside Nyumba.");return true;
    }
    private void saveOrShare(String url,String type){
        if(!sameOrigin(url,origin)){toast("Downloads must come from your Nyumba website.");return;}
        final String expectedOrigin=origin;
        final String cookie=CookieManager.getInstance().getCookie(url);
        final boolean receipt=Uri.parse(url).getPath().matches("/api/receipts/[\\w-]+/pdf");
        toast(receipt?"Preparing receipt PDF…":"Preparing download…");
        network.execute(()->{
            try{
                byte[] bytes=download(url,expectedOrigin,cookie,MAX_DOWNLOAD);
                if(receipt){
                    if(bytes.length<5||!new String(bytes,0,5,StandardCharsets.US_ASCII).equals("%PDF-"))throw new IOException("Not a PDF");
                    File dir=new File(getCacheDir(),"receipts");if(!dir.isDirectory()&&!dir.mkdirs())throw new IOException("Cannot prepare receipt");
                    File file=new File(dir,"receipt-"+UUID.randomUUID()+".pdf");try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
                    Uri content=Uri.parse("content://ug.nyumba.mobile.receipts/"+file.getName());
                    runOnUiThread(()->{
                        Intent share=new Intent(Intent.ACTION_SEND);share.setType("application/pdf");share.putExtra(Intent.EXTRA_STREAM,content);share.setClipData(ClipData.newRawUri("Nyumba receipt",content));share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        try{startActivity(Intent.createChooser(share,"Share receipt — choose WhatsApp and the tenant"));}catch(ActivityNotFoundException e){toast("Install an app that can receive PDF files.");}
                    });
                }else runOnUiThread(()->{
                    String actualType=type,extension="";
                    if(bytes.length>=5&&new String(bytes,0,5,StandardCharsets.US_ASCII).equals("%PDF-")){actualType="application/pdf";extension=".pdf";}
                    else if(bytes.length>=8&&(bytes[0]&255)==137&&bytes[1]==80&&bytes[2]==78&&bytes[3]==71){actualType="image/png";extension=".png";}
                    else if(bytes.length>=3&&(bytes[0]&255)==255&&(bytes[1]&255)==216&&(bytes[2]&255)==255){actualType="image/jpeg";extension=".jpg";}
                    else if("text/csv".equals(type))extension=".csv";
                    else if("application/json".equals(type))extension=".json";
                    pendingSave=bytes;Intent save=new Intent(Intent.ACTION_CREATE_DOCUMENT);save.addCategory(Intent.CATEGORY_OPENABLE);save.setType(actualType!=null?actualType:"application/octet-stream");save.putExtra(Intent.EXTRA_TITLE,"Nyumba-document"+extension);
                    try{startActivityForResult(save,SAVE_FILE);}catch(ActivityNotFoundException e){pendingSave=null;toast("No file saving app is installed.");}
                });
            }catch(Exception error){runOnUiThread(()->toast("Download failed. Check your connection and sign-in, then try again."));}
        });
    }
    private static byte[] download(String value,String expectedOrigin,String cookie,int max)throws Exception{
        if(!sameOrigin(value,expectedOrigin))throw new IOException("Untrusted download");
        HttpURLConnection connection=(HttpURLConnection)new URL(value).openConnection();connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(10000);connection.setReadTimeout(20000);if(cookie!=null)connection.setRequestProperty("Cookie",cookie);
        try{
            int status=connection.getResponseCode();if(status!=200)throw new IOException("Server did not return the requested file");
            if(connection.getContentLengthLong()>max)throw new IOException("File too large");
            try(InputStream input=connection.getInputStream();ByteArrayOutputStream output=new ByteArrayOutputStream()){
                byte[] buffer=new byte[8192];int n,total=0;while((n=input.read(buffer))!=-1){total+=n;if(total>max)throw new IOException("File too large");output.write(buffer,0,n);}return output.toByteArray();
            }
        }finally{connection.disconnect();}
    }
    private void clearExpiredReceipts(){File[] files=new File(getCacheDir(),"receipts").listFiles();if(files!=null)for(File file:files)if(file.lastModified()<System.currentTimeMillis()-24*60*60*1000L)file.delete();}
    private void toast(String value){Toast.makeText(this,value,Toast.LENGTH_LONG).show();}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK_FILE&&upload!=null){upload.onReceiveValue(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);upload=null;}
        if(request==SAVE_FILE){final byte[] bytes=pendingSave;pendingSave=null;if(result==RESULT_OK&&data!=null&&data.getData()!=null&&bytes!=null){final Uri target=data.getData();network.execute(()->{try(OutputStream out=getContentResolver().openOutputStream(target)){if(out==null)throw new IOException();out.write(bytes);runOnUiThread(()->toast("File saved."));}catch(Exception error){runOnUiThread(()->toast("Unable to save the file. Please try again."));}});}}
    }
    @Override public void onBackPressed(){
        if(web!=null&&sameOrigin(web.getUrl(),origin)){
            web.evaluateJavascript("(function(){var dialog=document.querySelector('[role=dialog]');if(dialog){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}var menu=document.querySelector('button[aria-label=\"Close menu\"]');if(menu){menu.click();return true;}return false;})()",closed->{if(!"true".equals(closed)){if(web!=null&&web.canGoBack())web.goBack();else MainActivity.super.onBackPressed();}});
        }else super.onBackPressed();
    }
    @Override protected void onPause(){CookieManager.getInstance().flush();super.onPause();}
    @Override protected void onDestroy(){if(upload!=null)upload.onReceiveValue(null);if(web!=null)web.destroy();network.shutdownNow();super.onDestroy();}
}
