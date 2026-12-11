package ee.rpe.haldus.tookaart;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

public final class MainActivity extends Activity {
    private static final String APP_NAME = "RPE Töökaart";
    private static final String PREF_ORIGIN = "server";
    private static final String PREF_AWAKE = "keep_screen_on";
    private static final int REQUEST_LOCATION = 64;

    private static final int NAVY = 0xff173b67;
    private static final int BACKGROUND = 0xfff5f7fb;
    private static final int DARK = 0xff172c4a;
    private static final int MUTED = 0xff415775;
    private static final int WARNING_BG = 0xfffef2e6;
    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT;
    private static final int WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    private SharedPreferences preferences;
    private String origin;
    private WebView web;
    private LinearLayout errorBar;
    private TextView errorText;
    private GeolocationPermissions.Callback locationCallback;
    private String locationOrigin;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        preferences = getSharedPreferences("rpe_tookaart", MODE_PRIVATE);
        origin = PortalAddress.fromInput(preferences.getString(PREF_ORIGIN, ""));
        if (origin != null) showMap();
        else showWelcome();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private LinearLayout column() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        return layout;
    }

    private TextView text(String value, int size, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextColor(color);
        view.setTextSize(size);
        return view;
    }

    private Button button(String label) {
        Button button = new Button(this);
        button.setAllCaps(false);
        button.setText(label);
        return button;
    }

    private static void heading(TextView view) {
        view.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) view.setAccessibilityHeading(true);
    }

    private EditText serverField(String value) {
        EditText field = new EditText(this);
        field.setId(View.generateViewId());
        field.setHint("https://app.rpehaldus.ee");
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        field.setSingleLine(true);
        field.setText(value);
        field.setImeOptions(EditorInfo.IME_ACTION_GO);
        return field;
    }

    private CheckBox screenPreference() {
        CheckBox choice = new CheckBox(this);
        choice.setText("Hoia kaardi ajal ekraan ärkvel");
        choice.setChecked(preferences.getBoolean(PREF_AWAKE, true));
        return choice;
    }

    private void showWelcome() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        LinearLayout body = column();
        body.setPadding(dp(24), dp(28), dp(24), dp(24));
        body.setBackgroundColor(BACKGROUND);
        scroll.addView(body, new ScrollView.LayoutParams(MATCH, WRAP));

        ImageView icon = new ImageView(this);
        icon.setImageResource(getApplicationInfo().icon);
        body.addView(icon, new LinearLayout.LayoutParams(dp(54), dp(54)));

        TextView title = text(APP_NAME, 30, DARK);
        heading(title);
        title.setPadding(0, dp(12), 0, dp(5));
        body.addView(title);
        TextView help = text("Sisesta ettevõtte RPE Halduse HTTPS-aadress ja logi sisse oma töökontoga.", 16, MUTED);
        help.setPadding(0, 0, 0, dp(21));
        body.addView(help);

        EditText input = serverField("");
        TextView label = text("Serveri aadress", 15, DARK);
        label.setLabelFor(input.getId());
        body.addView(label);
        body.addView(input, new LinearLayout.LayoutParams(MATCH, WRAP));
        CheckBox awake = screenPreference();
        body.addView(awake);

        Button connect = button("Ava töökaart");
        body.addView(connect, new LinearLayout.LayoutParams(MATCH, WRAP));
        View.OnClickListener submit = view -> selectServer(input, awake, null);
        connect.setOnClickListener(submit);
        input.setOnEditorActionListener((view, action, event) -> {
            if (action != EditorInfo.IME_ACTION_GO) return false;
            submit.onClick(view);
            return true;
        });

        TextView locationNote = text("GPS töötab avatud kaardil, kui oled töö alustanud ja lubanud telefonil asukohta kasutada.", 14, MUTED);
        locationNote.setPadding(0, dp(20), 0, 0);
        body.addView(locationNote);
        setContentView(scroll);
    }

    private void changeServer() {
        LinearLayout body = column();
        body.setPadding(dp(22), dp(6), dp(22), 0);
        EditText input = serverField(origin);
        TextView label = text("HTTPS-aadress", 14, DARK);
        label.setLabelFor(input.getId());
        body.addView(label);
        body.addView(input);
        CheckBox awake = screenPreference();
        body.addView(awake);
        body.addView(text("Serveri vahetamisel tuleb uuel aadressil sisse logida.", 14, MUTED));
        AlertDialog dialog = new AlertDialog.Builder(this).setTitle("Töökaardi server")
                .setView(body).setNegativeButton("Tühista", null).setPositiveButton("Salvesta", null).create();
        dialog.setOnShowListener(ignored -> dialog.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(view -> selectServer(input, awake, dialog)));
        dialog.show();
    }

    private void selectServer(EditText field, CheckBox awake, AlertDialog dialog) {
        String selected = PortalAddress.fromInput(field.getText().toString());
        if (selected == null) {
            field.setError("Sisesta kehtiv HTTPS-serveri aadress.");
            return;
        }
        preferences.edit().putString(PREF_ORIGIN, selected).putBoolean(PREF_AWAKE, awake.isChecked()).apply();
        if (dialog != null) dialog.dismiss();
        if (selected.equals(origin) && web != null) {
            web.setKeepScreenOn(awake.isChecked());
            return;
        }

        String previous = origin;
        origin = selected;
        if (previous == null) {
            showMap();
            return;
        }
        destroyWeb();
        WebStorage.getInstance().deleteOrigin(previous);
        GeolocationPermissions.getInstance().clear(previous);
        CookieManager.getInstance().removeAllCookies(ignored -> {
            CookieManager.getInstance().flush();
            if (!isFinishing() && !isDestroyed() && selected.equals(origin)) showMap();
        });
    }

    private void showMap() {
        LinearLayout screen = column();
        screen.setBackgroundColor(BACKGROUND);
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(10), 0, dp(5), 0);
        bar.setMinimumHeight(dp(52));
        bar.setBackgroundColor(NAVY);
        TextView title = text(APP_NAME, 17, 0xffffffff);
        title.setMaxLines(1);
        heading(title);
        bar.addView(title, new LinearLayout.LayoutParams(0, WRAP, 1));
        Button map = button("Kaart");
        Button settings = button("Server");
        bar.addView(map);
        bar.addView(settings);
        screen.addView(bar);

        errorBar = column();
        errorBar.setPadding(dp(12), dp(10), dp(12), dp(4));
        errorBar.setBackgroundColor(WARNING_BG);
        errorBar.setVisibility(View.GONE);
        errorText = text("", 15, DARK);
        errorText.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        errorBar.addView(errorText);
        Button retry = button("Proovi uuesti");
        errorBar.addView(retry, new LinearLayout.LayoutParams(WRAP, WRAP));
        screen.addView(errorBar);

        web = new WebView(this);
        web.setKeepScreenOn(preferences.getBoolean(PREF_AWAKE, true));
        configureWeb(web);
        screen.addView(web, new LinearLayout.LayoutParams(MATCH, 0, 1));
        setContentView(screen);
        web.loadUrl(origin + PortalAddress.WORK_MAP);
        retry.setOnClickListener(view -> web.loadUrl(origin + PortalAddress.WORK_MAP));
        map.setOnClickListener(view -> {
            if (errorBar.getVisibility() == View.VISIBLE || !PortalAddress.sameOrigin(origin, web.getUrl())) {
                web.loadUrl(origin + PortalAddress.WORK_MAP);
            } else {
                web.evaluateJavascript("window.location.hash = '#/toojaotus'", null);
            }
        });
        settings.setOnClickListener(view -> changeServer());
    }

    private void configureWeb(WebView view) {
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSafeBrowsingEnabled(true);
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, false);

        view.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri url = request.getUrl();
                if (PortalAddress.sameOrigin(origin, url.toString())) return false;
                if (request.hasGesture() && "https".equals(url.getScheme())) openBrowser(url);
                else showError("See aadress ei kuulu valitud töökaardi serverile.");
                return true;
            }

            @Override public void onPageStarted(WebView w, String address, android.graphics.Bitmap icon) {
                if (PortalAddress.sameOrigin(origin, address)) errorBar.setVisibility(View.GONE);
            }

            @Override public void onReceivedError(WebView w, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError("Töökaardi server ei vasta. Kontrolli ühendust ja serveri aadressi.");
            }

            @Override public void onReceivedHttpError(WebView w, WebResourceRequest request, WebResourceResponse error) {
                if (request.isForMainFrame()) showError("Töökaardi server vastas veaga (HTTP " + error.getStatusCode() + ").");
            }

            @Override public void onReceivedSslError(WebView w, SslErrorHandler handler, SslError error) {
                handler.cancel();
                if (PortalAddress.sameOrigin(origin, error.getUrl())) showError("Serveri HTTPS-sertifikaati ei saanud kontrollida.");
            }
        });

        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String address, GeolocationPermissions.Callback callback) {
                if (!PortalAddress.sameOrigin(origin, address) || !PortalAddress.sameOrigin(origin, view.getUrl())) {
                    callback.invoke(address, false, false);
                    return;
                }
                if (hasLocation()) {
                    callback.invoke(address, true, false);
                } else if (locationCallback == null) {
                    locationCallback = callback;
                    locationOrigin = address;
                    requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION,
                            Manifest.permission.ACCESS_COARSE_LOCATION }, REQUEST_LOCATION);
                } else {
                    callback.invoke(address, false, false);
                }
            }

            @Override public void onGeolocationPermissionsHidePrompt() {
                clearLocationPrompt();
            }

            @Override public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }
        });
    }

    private void showError(String message) {
        if (errorBar == null) return;
        errorText.setText(message);
        errorBar.setVisibility(View.VISIBLE);
    }

    private void openBrowser(Uri url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "Brauserit ei leitud.", Toast.LENGTH_SHORT).show();
        }
    }

    private boolean hasLocation() {
        return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void clearLocationPrompt() {
        locationCallback = null;
        locationOrigin = null;
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != REQUEST_LOCATION || locationCallback == null) return;
        GeolocationPermissions.Callback callback = locationCallback;
        String address = locationOrigin;
        clearLocationPrompt();
        boolean allowed = hasLocation() && web != null && PortalAddress.sameOrigin(origin, address)
                && PortalAddress.sameOrigin(origin, web.getUrl());
        callback.invoke(address, allowed, false);
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    private void destroyWeb() {
        clearLocationPrompt();
        if (web == null) return;
        web.stopLoading();
        ViewGroup parent = (ViewGroup) web.getParent();
        if (parent != null) parent.removeView(web);
        web.destroy();
        web = null;
    }

    @Override protected void onDestroy() {
        destroyWeb();
        super.onDestroy();
    }
}
