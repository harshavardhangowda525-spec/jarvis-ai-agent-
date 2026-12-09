package ai.jarvis.phone;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * JARVIS for Android: the liquid-glass phone app (/m) in a full-screen WebView,
 * with what a browser tab can't do well — the microphone for browser calls,
 * spoken replies without an extra tap, file uploads, the back button, and
 * staying signed in.
 */
public class MainActivity extends Activity {

    private static final int REQ_MIC = 1;
    private static final int REQ_FILE = 2;
    private static final String PREFS = "jarvis";
    private static final String KEY_URL = "url";

    private WebView web;
    private PermissionRequest pendingMic;
    private ValueCallback<Uri[]> pendingFiles;
    private boolean errorShown;
    private boolean triedRoot;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(5, 4, 10));
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(5, 4, 10));
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        fitSystemBars(root);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false); // JARVIS speaks its replies on a call
        s.setAllowFileAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " JarvisApp/" + BuildConfig.VERSION_NAME);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true); // the cloud PC's live view is an iframe

        web.addJavascriptInterface(new JarvisNative(), "JarvisNative");
        web.setWebViewClient(new JarvisClient());
        web.setWebChromeClient(new JarvisChrome());
        web.setDownloadListener((url, ua, cd, mime, len) -> openOutside(Uri.parse(url)));

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(startUrl());
        }
    }

    /**
     * "Jarvis, wake up — daddy's home": the page asks the phone to send the
     * Wake-on-LAN magic packet on the home Wi-Fi (a server can't reach a
     * sleeping laptop). Only ever sends that one UDP broadcast.
     */
    private static final class JarvisNative {
        @JavascriptInterface
        public String wakeLan(String mac, String broadcast) {
            String hex = mac == null ? "" : mac.replaceAll("[^0-9A-Fa-f]", "");
            if (hex.length() != 12) return "bad MAC address";
            byte[] m = new byte[6];
            for (int i = 0; i < 6; i++) m[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
            byte[] packet = new byte[102];
            for (int i = 0; i < 6; i++) packet[i] = (byte) 0xff;
            for (int i = 0; i < 16; i++) System.arraycopy(m, 0, packet, 6 + i * 6, 6);
            String addr = broadcast != null && broadcast.matches("^[0-9.]{7,15}$") ? broadcast : "255.255.255.255";
            try (DatagramSocket socket = new DatagramSocket()) {
                socket.setBroadcast(true);
                InetAddress target = InetAddress.getByName(addr);
                for (int port : new int[] {9, 7}) {
                    for (int k = 0; k < 3; k++) socket.send(new DatagramPacket(packet, packet.length, target, port));
                }
                return "ok";
            } catch (Exception e) {
                return e.getMessage() == null ? "send failed" : e.getMessage();
            }
        }
    }

    /** Keep the page clear of the status bar, the gesture bar and the keyboard. */
    private void fitSystemBars(View root) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
                return WindowInsets.CONSUMED;
            });
        }
    }

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private String startUrl() {
        String saved = prefs().getString(KEY_URL, null);
        return saved != null && !saved.isEmpty() ? saved : BuildConfig.DEFAULT_URL;
    }

    private String host(String url) {
        String h = Uri.parse(url).getHost();
        return h == null ? "" : h;
    }

    private void openOutside(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException ignored) {
            // nothing on the phone can open it
        }
    }

    private class JarvisClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            if (!req.isForMainFrame()) return false;
            Uri uri = req.getUrl();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme();
            if (!scheme.equals("http") && !scheme.equals("https")) {
                openOutside(uri); // tel:, mailto:, whatsapp:, intent: …
                return true;
            }
            // JARVIS's own pages stay in the app; other websites open in the browser.
            if (host(uri.toString()).equalsIgnoreCase(host(startUrl()))) return false;
            openOutside(uri);
            return true;
        }

        @Override
        public void onPageStarted(WebView view, String url, Bitmap favicon) {
            errorShown = false;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            CookieManager.getInstance().flush(); // stay signed in
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse res) {
            // The server is running an older JARVIS without the phone app: open its home instead.
            if (req.isForMainFrame() && res.getStatusCode() == 404 && !triedRoot) {
                Uri u = req.getUrl();
                if (u.getPath() != null && u.getPath().startsWith("/m")) {
                    triedRoot = true;
                    view.loadUrl(u.getScheme() + "://" + u.getEncodedAuthority() + "/");
                }
            }
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame()) showOffline(String.valueOf(err.getDescription()));
        }
    }

    private class JarvisChrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                List<String> wanted = new ArrayList<>(Arrays.asList(request.getResources()));
                if (!wanted.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    if (pendingMic != null) pendingMic.deny();
                    pendingMic = request;
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingFiles != null) pendingFiles.onReceiveValue(null);
            pendingFiles = callback;
            try {
                startActivityForResult(params.createIntent(), REQ_FILE);
                return true;
            } catch (ActivityNotFoundException e) {
                pendingFiles = null;
                return false;
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQ_MIC || pendingMic == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            pendingMic.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            pendingMic.deny();
        }
        pendingMic = null;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && pendingFiles != null) {
            pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            pendingFiles = null;
        }
    }

    /** JARVIS isn't reachable: retry, or point the app at another JARVIS (e.g. the laptop). */
    private void showOffline(String why) {
        if (errorShown || isFinishing()) return;
        errorShown = true;
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Can't reach JARVIS")
                .setMessage(startUrl() + "\n\n" + why + "\n\nCheck your internet, or change the address JARVIS runs at.")
                .setCancelable(false)
                .setPositiveButton("Retry", (d, w) -> web.loadUrl(startUrl()))
                .setNeutralButton("Change address", (d, w) -> askAddress())
                .show();
    }

    private void askAddress() {
        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(startUrl());
        input.setSelectAllOnFocus(true);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        FrameLayout box = new FrameLayout(this);
        box.setPadding(pad, pad / 2, pad, 0);
        box.addView(input);
        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("JARVIS address")
                .setMessage("Where JARVIS runs, e.g. https://your-jarvis.vercel.app/m")
                .setView(box)
                .setCancelable(false)
                .setPositiveButton("Connect", (d, w) -> {
                    String url = input.getText().toString().trim();
                    if (!url.isEmpty() && !url.matches("(?i)^https?://.*")) url = "https://" + url;
                    if (url.isEmpty()) url = BuildConfig.DEFAULT_URL;
                    prefs().edit().putString(KEY_URL, url).apply();
                    triedRoot = false;
                    web.loadUrl(url);
                })
                .setNegativeButton("Reset", (d, w) -> {
                    prefs().edit().remove(KEY_URL).apply();
                    triedRoot = false;
                    web.loadUrl(BuildConfig.DEFAULT_URL);
                })
                .show();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
