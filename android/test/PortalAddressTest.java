package ee.rpe.haldus.tookaart;

import java.util.Objects;

public final class PortalAddressTest {
    public static void main(String[] args) {
        expect("https://app.example.ee", PortalAddress.fromInput(" App.Example.ee "));
        expect("https://app.example.ee", PortalAddress.fromInput("https://APP.example.ee:443/"));
        expect("https://app.example.ee:8443", PortalAddress.fromInput("app.example.ee:8443"));
        expect(null, PortalAddress.fromInput("http://app.example.ee"));
        expect(null, PortalAddress.fromInput("https://app.example.ee:0"));
        expect(null, PortalAddress.fromInput("https://app.example.ee:65536"));
        expect(null, PortalAddress.fromInput("https://app.example.ee/portal"));
        expect(null, PortalAddress.fromInput("https://app.example.ee/?from=https://other.example.ee"));
        expect(null, PortalAddress.fromInput("https://app.example.ee@other.example.ee"));
        expect(null, PortalAddress.fromInput("https://app.example.ee/#/toojaotus"));
        expect(true, PortalAddress.sameOrigin("https://app.example.ee", "HTTPS://App.Example.ee:443/#/toojaotus"));
        expect(false, PortalAddress.sameOrigin("https://app.example.ee", "https://app.example.ee.other.example.ee/"));
        expect(false, PortalAddress.sameOrigin("https://app.example.ee", "https://app.example.ee:8443/"));
        expect(false, PortalAddress.sameOrigin("https://app.example.ee", "http://app.example.ee/"));
        expect(false, PortalAddress.sameOrigin("https://app.example.ee", "file:///tmp/index.html"));
        System.out.println("Android serveriaadressi kontrollid läbisid.");
    }

    private static void expect(Object expected, Object result) {
        if (!Objects.equals(expected, result)) {
            throw new AssertionError("Expected " + expected + ", got " + result);
        }
    }
}
