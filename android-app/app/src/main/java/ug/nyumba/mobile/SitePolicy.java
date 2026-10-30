package ug.nyumba.mobile;

import java.net.URI;
import java.util.Locale;

/** Network origin policy shared by setup, navigation and authenticated downloads. */
public final class SitePolicy {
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
    public static boolean sameOrigin(String url,String expected){
        try {
            URI uri=new URI(url);
            return expected.equals(normalOrigin(new URI(uri.getScheme(),uri.getAuthority(),"/",null,null).toString()))&&uri.getUserInfo()==null;
        } catch(Exception error){return false;}
    }
}
