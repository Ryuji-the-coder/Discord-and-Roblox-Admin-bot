package app.staffpanel;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Opens your staff dashboard full screen.
 * The first time, it asks for the dashboard's address (your Tailscale address).
 * Long-press the app icon > "Change address" to change it later.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "staffpanel";
    private static final String KEY_URL = "dashboardUrl";
    private static final String SETUP_PAGE = "file:///android_asset/setup.html";
    private static final String ERROR_PAGE = "file:///android_asset/offline.html";
    private static final int PICK_FILE = 1;

    private WebView web;
    private SwipeRefreshLayout swipe;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Window w = getWindow();
        w.setStatusBarColor(Color.parseColor("#14151a"));
        w.setNavigationBarColor(Color.parseColor("#14151a"));

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#14151a"));
        // Pull down at the top of a page to reload it
        swipe = new SwipeRefreshLayout(this);
        swipe.addView(web);
        swipe.setColorSchemeColors(Color.parseColor("#e8a33d"));
        swipe.setProgressBackgroundColorSchemeColor(Color.parseColor("#1d1f26"));
        swipe.setOnChildScrollUpCallback((parent, child) -> web.getScrollY() > 0);
        swipe.setOnRefreshListener(() -> {
            if (onOurPages()) openDashboard();
            else web.reload();
        });
        setContentView(swipe);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setUserAgentString(s.getUserAgentString() + " StaffPanelApp/1");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.addJavascriptInterface(new Bridge(), "StaffPanelApp");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) -> {
            if (url.startsWith("blob:")) return; // handled by the page script (see hooks)
            String name = URLUtil.guessFileName(url, contentDisposition, mimeType);
            openOutside(url);
            toast("Downloading " + name + " in your browser");
        });

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else if (getIntent() != null && getIntent().getBooleanExtra("changeAddress", false)) {
            web.loadUrl(SETUP_PAGE);
        } else if (getIntent() != null && getIntent().getStringExtra("page") != null) {
            openPage(getIntent().getStringExtra("page"));
        } else {
            openDashboard();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getBooleanExtra("changeAddress", false)) web.loadUrl(SETUP_PAGE);
        else if (intent.getStringExtra("page") != null) openPage(intent.getStringExtra("page"));
    }

    /** Long-press shortcuts (Search, Team space, Toolbox, Bot log): open the dashboard on that page. */
    private void openPage(String page) {
        if (!page.matches("[a-z]{1,20}")) { openDashboard(); return; }
        String url = savedUrl();
        if (url.isEmpty()) { web.loadUrl(SETUP_PAGE); return; }
        String now = web.getUrl();
        if (now != null && isDashboard(Uri.parse(now))) {
            web.evaluateJavascript("typeof showPage === 'function' ? (showPage('" + page + "'), 1) : 0", (r) -> {
                if (!"1".equals(r)) web.loadUrl(url.replaceAll("#.*$", "") + "#" + page);
            });
        } else {
            web.loadUrl(url.replaceAll("#.*$", "") + "#" + page);
        }
    }

    private String savedUrl() {
        return getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_URL, "");
    }

    private void openDashboard() {
        String url = savedUrl();
        web.loadUrl(url.isEmpty() ? SETUP_PAGE : url);
    }

    private boolean isDashboard(Uri uri) {
        String saved = savedUrl();
        if (saved.isEmpty() || uri == null || uri.getHost() == null) return false;
        Uri base = Uri.parse(saved);
        return uri.getHost().equalsIgnoreCase(base.getHost()) && uri.getPort() == base.getPort();
    }

    private boolean onOurPages() {
        String url = web.getUrl();
        return url != null && url.startsWith("file:///android_asset/");
    }

    private void openOutside(String url) {
        try {
            Intent i;
            if (url.startsWith("intent:")) {
                i = Intent.parseUri(url, Intent.URI_INTENT_SCHEME);
                i.addCategory(Intent.CATEGORY_BROWSABLE);
                i.setComponent(null);
                i.setSelector(null);
            } else {
                i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            }
            startActivity(i);
        } catch (ActivityNotFoundException | java.net.URISyntaxException e) {
            toast("No app on this phone can open that.");
        }
    }

    private void toast(String text) {
        runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_LONG).show());
    }

    /** Things the web page can't do inside an app on its own: share, copy, save downloads. */
    private static final String HOOKS =
        "(function(){if(window.__staffPanelHooks)return;window.__staffPanelHooks=true;" +
        "var A=window.StaffPanelApp;" +
        "navigator.share=function(d){d=d||{};A.share(String(d.title||''),String(d.text||'')+(d.url?'\\n'+d.url:''));return Promise.resolve();};" +
        "try{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:function(t){A.copy(String(t));return Promise.resolve();},readText:function(){return Promise.resolve('');}}});}catch(e){}" +
        "var click=HTMLAnchorElement.prototype.click;" +
        "HTMLAnchorElement.prototype.click=function(){var h=this.href||'';" +
        "if(h.indexOf('blob:')===0||h.indexOf('data:')===0){var name=this.download||'download';" +
        "fetch(h).then(function(r){return r.blob();}).then(function(b){var fr=new FileReader();" +
        "fr.onload=function(){var s=String(fr.result);A.saveFile(s.slice(s.indexOf(',')+1),b.type||'application/octet-stream',name);};fr.readAsDataURL(b);});return;}" +
        "return click.apply(this,arguments);};})();";

    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            String scheme = uri.getScheme() == null ? "" : uri.getScheme();
            if (scheme.equals("file")) return false;
            if ((scheme.equals("http") || scheme.equals("https")) && isDashboard(uri)) return false;
            openOutside(uri.toString()); // mailto:, other websites, Roblox profiles...
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            swipe.setRefreshing(false);
            if (url != null && !url.startsWith("file:")) view.evaluateJavascript(HOOKS, null);
            CookieManager.getInstance().flush();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && !request.getUrl().toString().startsWith("file:")) {
                view.loadUrl(ERROR_PAGE);
            }
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            try {
                // Pictures (e.g. evidence) also offer the camera. Any other file (a bot update zip,
                // a .rbxl game file for "Publish a game update") opens the phone's files instead.
                boolean images = false;
                boolean onlyImages = true;
                for (String t : params.getAcceptTypes()) {
                    if (t == null || t.isEmpty()) { onlyImages = false; continue; }
                    for (String one : t.split(",")) {
                        String x = one.trim();
                        if (x.startsWith("image")) images = true;
                        else if (!x.isEmpty()) onlyImages = false;
                    }
                }
                Intent pick = params.createIntent();
                if (!images) {
                    // Any kind of file (Android doesn't know .rbxl, so don't filter by type)
                    pick = new Intent(Intent.ACTION_GET_CONTENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType("*/*");
                }
                Intent chooser = Intent.createChooser(pick, images && onlyImages ? "Choose a picture" : "Choose a file");
                cameraUri = null;
                if (images) {
                    try {
                        File dir = new File(getCacheDir(), "camera");
                        dir.mkdirs();
                        File photo = new File(dir, "photo-" + System.currentTimeMillis() + ".jpg");
                        cameraUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", photo);
                        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                        camera.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                        camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { camera });
                    } catch (Exception ignored) {
                        cameraUri = null;
                    }
                }
                startActivityForResult(chooser, PICK_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                toast("No app on this phone can pick files.");
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == PICK_FILE && fileCallback != null) {
            Uri[] picked = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            if (picked == null && resultCode == RESULT_OK && cameraUri != null) picked = new Uri[] { cameraUri }; // a photo just taken
            fileCallback.onReceiveValue(picked);
            fileCallback = null;
            cameraUri = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Called from the app's own pages and from the hooks above. */
    private class Bridge {
        @JavascriptInterface
        public void setUrl(String url) {
            runOnUiThread(() -> {
                if (!onOurPages()) return; // only our setup page may change the address
                String u = url == null ? "" : url.trim();
                if (!u.startsWith("http://") && !u.startsWith("https://")) u = "https://" + u;
                while (u.endsWith("/")) u = u.substring(0, u.length() - 1);
                Uri uri = Uri.parse(u);
                if (uri.getHost() == null || uri.getHost().isEmpty()) {
                    toast("That doesn't look like a web address.");
                    return;
                }
                getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_URL, u).apply();
                web.clearHistory();
                web.loadUrl(u);
            });
        }

        @JavascriptInterface
        public String getUrl() {
            return savedUrl();
        }

        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> { if (onOurPages()) openDashboard(); });
        }

        @JavascriptInterface
        public void changeAddress() {
            runOnUiThread(() -> { if (onOurPages()) web.loadUrl(SETUP_PAGE); });
        }

        @JavascriptInterface
        public void share(String title, String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            if (title != null && !title.isEmpty()) {
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                i.putExtra(Intent.EXTRA_TITLE, title);
            }
            i.putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Send with")));
        }

        @JavascriptInterface
        public void copy(String text) {
            runOnUiThread(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("Copied", text));
                if (Build.VERSION.SDK_INT < 33) toast("Copied");
            });
        }

        @JavascriptInterface
        public void saveFile(String base64, String mime, String name) {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    v.put(MediaStore.Downloads.MIME_TYPE, mime);
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) throw new Exception("no space");
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        out.write(bytes);
                    }
                    toast("Saved " + safe + " to Downloads");
                } else {
                    File dir = new File(getCacheDir(), "shared");
                    dir.mkdirs();
                    File f = new File(dir, safe);
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(bytes);
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".files", f);
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_STREAM, uri);
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    runOnUiThread(() -> startActivity(Intent.createChooser(i, "Save or send " + safe)));
                }
            } catch (Exception e) {
                toast("Couldn't save the file: " + e.getMessage());
            }
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("Leave the app?")
            .setPositiveButton("Leave", (d, i) -> finish())
            .setNeutralButton("Change address", (d, i) -> web.loadUrl(SETUP_PAGE))
            .setNegativeButton("Stay", null)
            .show();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
    }
}
