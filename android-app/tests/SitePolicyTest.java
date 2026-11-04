import ug.nyumba.mobile.SitePolicy;

public final class SitePolicyTest {
    private static int checks=0;
    private static void check(boolean result,String message){checks++;if(!result)throw new AssertionError(message);}
    public static void main(String[] args)throws Exception{
        String origin=SitePolicy.normalOrigin(" https://NYUMBA.example:443/ ");
        check(origin.equals("https://nyumba.example"),"Canonical HTTPS origin");
        check(SitePolicy.normalOrigin("https://nyumba.example:8443").equals("https://nyumba.example:8443"),"Explicit alternate HTTPS port");
        String[] invalid={"http://nyumba.example","https://localhost","https://127.0.0.1","https://127.0.0.2","https://[::1]","https://user:secret@nyumba.example","https://nyumba.example/path","https://nyumba.example/?token=private","https://nyumba.example/#fragment","https://nyumba.example:70000","https://nyumba.example:0","javascript:alert(1)","file:///data/private",""};
        for(String value:invalid){boolean rejected=false;try{SitePolicy.normalOrigin(value);}catch(Exception expected){rejected=true;}check(rejected,"Reject unsafe setup address: "+value);}
        check(SitePolicy.sameOrigin("https://nyumba.example/api/receipts/abc/pdf?paper=A4",origin),"Authenticated same-origin PDF");
        check(SitePolicy.sameOrigin("https://nyumba.example:443/api/health",origin),"Default HTTPS port equivalent");
        for(String value:new String[]{"https://nyumba.example.evil/api/receipts/abc/pdf","https://other.example/api/receipts/abc/pdf","http://nyumba.example/api/receipts/abc/pdf","https://nyumba.example:8443/api/receipts/abc/pdf","https://secret@nyumba.example/api/receipts/abc/pdf","file:///data/private","/api/receipts/abc/pdf","not a URL"})check(!SitePolicy.sameOrigin(value,origin),"Do not forward cookies to untrusted URL: "+value);
        check(SitePolicy.PRODUCTION_ORIGIN.equals("https://nyumba-rent.mpuugadavis67.workers.dev"),"Production opens directly without website setup");
        for(String path:new String[]{"/api/receipts/abc/pdf?paper=58mm","/api/documents/abc","/api/reports/pdf","/api/reports/csv?from=2026-01-01","/api/account/export","/api/printing/test?paper=80mm"})
            check(SitePolicy.isDownload(origin+path,origin),"Allowed authenticated download: "+path);
        for(String path:new String[]{"/api/me","/api/payments","/api/receipts/abc/pdf/extra","/api/documents/abc/../../me","/assets/main.js","/"})
            check(!SitePolicy.isDownload(origin+path,origin),"Reject unexpected native download: "+path);
        check(!SitePolicy.isDownload("https://other.example/api/receipts/abc/pdf",origin),"Never forward cookies off site");
        check(SitePolicy.isPrintable(origin+"/api/receipts/abc/pdf?paper=A4",origin),"Print actual receipt PDF");
        check(SitePolicy.isDownload(origin+"/api/receipts/purchase-abc/pdf",origin),"Existing app supports protected software purchase PDFs");
        check(SitePolicy.isPrintable(origin+"/api/receipts/purchase-manual-abc/pdf",origin),"Existing print bridge supports software purchase receipts");
        check(!SitePolicy.isDownload("https://other.example/api/receipts/purchase-abc/pdf",origin),"Purchase receipts cannot forward cookies to another host");
        check(SitePolicy.isPrintable(origin+"/api/printing/test?paper=58mm",origin),"Print calibration PDF");
        check(!SitePolicy.isPrintable(origin+"/api/documents/abc",origin),"Identity documents cannot enter receipt print bridge");
        check(!SitePolicy.isPrintable(origin+"/api/account/export",origin),"Account export is not a print action");
        check(SitePolicy.mimeType(origin+"/api/printing/test?paper=80mm").equals("application/pdf"),"Printer sample type");
        check(SitePolicy.mimeType(origin+"/api/reports/csv").equals("text/csv"),"Report CSV type");
        System.out.println(checks+" Android connection policy checks passed.");
    }
}
