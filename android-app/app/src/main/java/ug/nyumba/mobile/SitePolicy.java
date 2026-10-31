package ug.nyumba.mobile;

import java.net.URI;
import java.util.Locale;

/** Network origin policy shared by setup, navigation and authenticated downloads. */
public final class SitePolicy {
    public static final String PRODUCTION_ORIGIN="https://nyumba-rent.mpuugadavis67.workers.dev";
    private SitePolicy() {}
    public static String normalOrigin(String value) throws Exception {
        URI uri=new URI(value.trim());String host=uri.getHost();
        if(!"https".equalsIgnoreCase(uri.getScheme())||host==null||uri.getUserInfo()!=null||uri.getQuery()!=null||uri.getFragment()!=null||!(uri.getPath().isEmpty()||"/".equals(uri.getPath()))||uri.getPort()>65535||uri.getPort()==0)
            throw new Exception("Use an HTTPS website address without a path, query or password.");
        String plainHost=host.replace("[", "").replace("]", "");
        if(plainHost.equalsIgnoreCase("localhost")||plainHost.startsWith("127.")||plainHost.equals("::1"))
            throw new Exception("Use your hosted Nyumba address, not this phone’s localhost address.");
        return "https://"+host.toLowerCase(Locale.ROOT)+(uri.getPort()!=-1&&uri.getPort()!=443?":"+uri.getPort():"");
    }
    public static boolean isDownload(String url,String expected){
        if(!sameOrigin(url,expected))return false;
        try{
            String path=new URI(url).getPath();
            return path.matches("/api/receipts/[\\w-]+/pdf")||path.matches("/api/documents/[\\w-]+")||
                path.equals("/api/reports/pdf")||path.equals("/api/reports/csv")||path.equals("/api/account/export")||path.equals("/api/printing/test");
        }catch(Exception error){return false;}
    }
    public static boolean isPrintable(String url,String expected){
        if(!isDownload(url,expected))return false;
        try{String path=new URI(url).getPath();return path.matches("/api/receipts/[\\w-]+/pdf")||path.equals("/api/reports/pdf")||path.equals("/api/printing/test");}catch(Exception error){return false;}
    }
    public static String mimeType(String url){
        try{String path=new URI(url).getPath();if(path.endsWith("/pdf")||path.equals("/api/printing/test"))return "application/pdf";if(path.endsWith("/csv"))return "text/csv";if(path.equals("/api/account/export"))return "application/json";}catch(Exception ignored){}
        return "application/octet-stream";
    }
    public static boolean sameOrigin(String url,String expected){
        try {
            URI uri=new URI(url);
            return expected.equals(normalOrigin(new URI(uri.getScheme(),uri.getAuthority(),"/",null,null).toString()))&&uri.getUserInfo()==null;
        } catch(Exception error){return false;}
    }
}
