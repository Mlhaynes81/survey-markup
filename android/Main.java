package io.github.mlhaynes81.surveymarkup;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.*;
import java.io.*;
import java.util.*;

/** Shows the web app from files inside this app. Nothing is loaded from the internet, and the app has no permission to use it. */
public class Main extends Activity {
  static final String HOST = "appassets.androidplatform.net"; // set aside by Google for files inside an app; it never goes online
  static final int ASK_VIDEO = 1, ASK_PHOTO = 2, PICK = 3, PHOTO = 4;
  WebView web; PermissionRequest video; ValueCallback<Uri[]> picking; Uri photo;

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); show();
  }

  void show() {
    web = new WebView(this); web.setBackgroundColor(0xff14191d); setContentView(web);
    WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0); // test builds only
    WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false); s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setSupportZoom(false);
    web.addJavascriptInterface(new Phone(), "Phone"); web.setWebViewClient(new Pages()); web.setWebChromeClient(new Asks()); web.loadUrl("https://" + HOST + "/");
  }

  // ---------- files inside the app ----------
  class Pages extends WebViewClient {
    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
      Uri u = r.getUrl(); String host = u.getHost(), at = u.getPath(), file = null; if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return null;
      if (HOST.equals(host)) file = at == null || at.length() < 2 ? "index.html" : at.substring(1);
      else if ("cdnjs.cloudflare.com".equals(host) && at != null && at.startsWith("/ajax/libs/")) file = "lib/" + at.substring(11); // the PDF tools, packed in by build.sh
      Map<String, String> head = new HashMap<>(); head.put("Access-Control-Allow-Origin", "*"); head.put("Cache-Control", "no-store");
      try { if (file != null) return new WebResourceResponse(typeOf(file), file.endsWith(".png") ? null : "utf-8", 200, "OK", head, getAssets().open("web/" + file)); } catch (IOException e) { /* not in the app */ }
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", head, new ByteArrayInputStream(new byte[0]));
    }
    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
      if (HOST.equals(r.getUrl().getHost())) return false; go(r.getUrl(), null); return true;
    }
    @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { // the phone ran short of memory: start the page again, saved work is still there
      if (picking != null) { picking.onReceiveValue(null); picking = null; } video = null; v.destroy(); show(); return true;
    }
  }
  static String typeOf(String f) {
    return f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : f.endsWith(".css") ? "text/css" : f.endsWith(".png") ? "image/png" : f.endsWith(".webmanifest") ? "application/manifest+json" : "application/octet-stream";
  }
  void go(Uri u, String app) { // Claude, or a browser
    if (!"https".equals(u.getScheme())) return; Intent i = new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try { startActivity(new Intent(i).setPackage(app)); } catch (ActivityNotFoundException e) { if (app != null) go(u, null); }
  }

  // ---------- camera and picking files ----------
  class Asks extends WebChromeClient {
    @Override public void onPermissionRequest(PermissionRequest r) {
      if (!HOST.equals(r.getOrigin().getHost()) || !Arrays.asList(r.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { r.deny(); return; }
      if (allowed()) r.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); else { video = r; requestPermissions(new String[] { Manifest.permission.CAMERA }, ASK_VIDEO); }
    }
    @Override public void onPermissionRequestCanceled(PermissionRequest r) { video = null; }
    @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
      if (picking != null) picking.onReceiveValue(null); picking = done;
      if (p.isCaptureEnabled()) { if (allowed()) takePhoto(); else requestPermissions(new String[] { Manifest.permission.CAMERA }, ASK_PHOTO); return true; }
      Set<String> types = new LinkedHashSet<>(); for (String a : p.getAcceptTypes()) for (String t : a.split(",")) if (t.contains("/")) types.add(t.trim());
      if (types.contains("application/zip")) types.add("application/octet-stream"); // how some phones label a ZIP
      Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(types.size() == 1 ? types.iterator().next() : "*/*"); if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
      try { startActivityForResult(i, PICK); } catch (ActivityNotFoundException e) { picked(null); } return true;
    }
  }
  boolean allowed() { return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED; }
  void picked(Uri u) { if (picking != null) picking.onReceiveValue(u == null ? null : new Uri[] { u }); picking = null; }
  void takePhoto() { // the phone's own camera app
    ContentValues c = new ContentValues(); c.put(MediaStore.Images.Media.DISPLAY_NAME, "Survey " + System.currentTimeMillis() + ".jpg"); c.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg"); c.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Survey markup");
    try { photo = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c); startActivityForResult(new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION), PHOTO); }
    catch (RuntimeException e) { dropPhoto(); picked(null); }
  }
  void dropPhoto() { if (photo != null) try { getContentResolver().delete(photo, null, null); } catch (RuntimeException e) { /* already gone */ } photo = null; }
  @Override public void onRequestPermissionsResult(int ask, String[] names, int[] answers) {
    if (ask == ASK_VIDEO && video != null) { if (allowed()) video.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE }); else video.deny(); video = null; }
    if (ask == ASK_PHOTO) { if (allowed()) takePhoto(); else picked(null); }
  }
  @Override protected void onActivityResult(int ask, int result, Intent data) {
    if (ask == PICK) picked(result == RESULT_OK && data != null ? data.getData() : null);
    if (ask == PHOTO) { if (result == RESULT_OK) { picked(photo); photo = null; } else { dropPhoto(); picked(null); } }
  }

  // ---------- what the page can ask the phone to do (window.Phone, see export.js) ----------
  class Phone {
    Uri file, shared; OutputStream out; String type, sharedType; boolean photo;
    @JavascriptInterface public synchronized boolean start(String name, String mime) { // a new file in Downloads
      drop(); type = mime; photo = false; ContentValues c = new ContentValues(); c.put(MediaStore.Downloads.DISPLAY_NAME, name); c.put(MediaStore.Downloads.MIME_TYPE, mime); c.put(MediaStore.Downloads.IS_PENDING, 1);
      try { file = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, c); out = getContentResolver().openOutputStream(file); return out != null; } catch (IOException | RuntimeException e) { drop(); return false; }
    }
    @JavascriptInterface public synchronized boolean startPhoto(String name, String mime, String folder) { // a photo in Pictures, where the gallery shows it. It stays when the app is removed
      drop(); type = mime; photo = true; ContentValues c = new ContentValues(); c.put(MediaStore.Images.Media.DISPLAY_NAME, name); c.put(MediaStore.Images.Media.MIME_TYPE, mime); c.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/Survey markup/" + folder); c.put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis()); c.put(MediaStore.Images.Media.IS_PENDING, 1);
      try { file = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, c); out = getContentResolver().openOutputStream(file); return out != null; } catch (IOException | RuntimeException e) { drop(); return false; }
    }
    @JavascriptInterface public synchronized boolean add(String part) { try { out.write(Base64.decode(part, Base64.DEFAULT)); return true; } catch (IOException | RuntimeException e) { drop(); return false; } }
    @JavascriptInterface public synchronized boolean finish() {
      try { out.close(); out = null; ContentValues c = new ContentValues(); c.put(MediaStore.Downloads.IS_PENDING, 0); getContentResolver().update(file, c, null, null); if (!photo) { shared = file; sharedType = type; } return true; } catch (IOException | RuntimeException e) { drop(); return false; }
    }
    void drop() { if (out == null) return; try { out.close(); } catch (IOException e) { /* closing anyway */ } out = null; try { getContentResolver().delete(file, null, null); } catch (RuntimeException e) { /* already gone */ } file = null; } // half a file is worse than none
    @JavascriptInterface public void share() {
      if (shared == null) return; Intent i = new Intent(Intent.ACTION_SEND).setType(sharedType).putExtra(Intent.EXTRA_STREAM, shared).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); i.setClipData(ClipData.newRawUri("", shared));
      runOnUiThread(() -> startActivity(Intent.createChooser(i, null)));
    }
    @JavascriptInterface public void shareWith(String words) { // straight to the Claude app when it takes the file, or else the phone's own list of apps
      if (shared == null) return; Intent i = new Intent(Intent.ACTION_SEND).setType(sharedType).putExtra(Intent.EXTRA_STREAM, shared).putExtra(Intent.EXTRA_TEXT, words).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION); i.setClipData(ClipData.newRawUri("", shared));
      runOnUiThread(() -> { try { startActivity(new Intent(i).setPackage("com.anthropic.claude")); } catch (RuntimeException e) { startActivity(Intent.createChooser(i, null)); } });
    }
    @JavascriptInterface public void open(String url, String app) { runOnUiThread(() -> go(Uri.parse(url), app)); }
  }

  @SuppressWarnings("deprecation") @Override public void onBackPressed() { web.evaluateJavascript("!!(window.goBack && goBack())", used -> { if (!"true".equals(used)) moveTaskToBack(true); }); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
