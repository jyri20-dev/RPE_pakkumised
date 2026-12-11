package ee.rpe.haldus.tookaart;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

final class PortalAddress {
    static final String WORK_MAP = "/#/toojaotus";

    static String fromInput(String input) {
        String address = input.trim();
        if (address.isEmpty()) return null;
        if (!address.contains("://")) address = "https://" + address;
        try {
            URI uri = new URI(address);
            String path = uri.getRawPath();
            if ((path != null && !path.isEmpty() && !"/".equals(path))
                    || uri.getRawQuery() != null || uri.getRawFragment() != null) return null;
            return originOf(uri);
        } catch (URISyntaxException e) {
            return null;
        }
    }

    static boolean sameOrigin(String origin, String address) {
        if (origin == null || address == null) return false;
        try {
            return origin.equals(originOf(new URI(address)));
        } catch (URISyntaxException e) {
            return false;
        }
    }

    private static String originOf(URI uri) throws URISyntaxException {
        String host = uri.getHost();
        int port = uri.getPort();
        if (!"https".equalsIgnoreCase(uri.getScheme()) || host == null || uri.getRawUserInfo() != null
                || port == 0 || port > 65535) return null;
        return new URI("https", null, host.toLowerCase(Locale.ROOT), port == 443 ? -1 : port,
                null, null, null).toASCIIString();
    }

    private PortalAddress() {}
}
