package com.tajmaster.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.MediaRecorder;
import android.net.Uri;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.util.Base64;
import android.webkit.ValueCallback;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;

public class MainActivity extends Activity {
    private static final int AUDIO_PERMISSION_REQUEST = 42;
    private static final int MAX_RECORDING_MILLISECONDS = 300_000;
    private static final String APP_ASSET_PREFIX = "file:///android_asset/";
    private static final String FILE_PROVIDER_AUTHORITY_SUFFIX = ".fileprovider";
    private static final String SHARE_CHOOSER_TITLE = "ابعت التسجيل للسائق";
    private static final int BACKUP_FILE_CHOOSER_REQUEST = 1002;

    private WebView webView;
    private SpeechRecognizer speechRecognizer;
    private MediaRecorder recorder;
    private MediaPlayer player;
    private AudioManager audioManager;
    private AudioManager.OnAudioFocusChangeListener audioFocusChangeListener;
    private Object audioFocusRequest;
    private File currentRecording;
    private String pendingAudioAction;
    private ValueCallback<Uri[]> backupFileCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        // الاتصال بالسيرفر (Firestore) من ملفات التطبيق المحلية
        webView.getSettings().setAllowFileAccessFromFileURLs(true);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(true);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleExternalUrl(request.getUrl().toString());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return handleExternalUrl(url);
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            // اختيار ملف النسخة الاحتياطية للاسترجاع
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (backupFileCallback != null) {
                    backupFileCallback.onReceiveValue(null);
                }
                backupFileCallback = callback;
                Intent intent = params.createIntent();
                try {
                    startActivityForResult(intent, BACKUP_FILE_CHOOSER_REQUEST);
                } catch (ActivityNotFoundException error) {
                    backupFileCallback = null;
                    return false;
                }
                return true;
            }
        });
        webView.addJavascriptInterface(new AndroidBridge(), "TajMasterAndroid");
        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    private boolean handleExternalUrl(String url) {
        if (url.startsWith(APP_ASSET_PREFIX)) {
            return false;
        }
        if (url.startsWith("http://") || url.startsWith("https://")) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (ActivityNotFoundException ignored) {
                // مفيش تطبيق يقدر يفتح اللينك ده
            }
        }
        return true;
    }

    private void runWithAudioPermission(String action) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            runAudioAction(action);
            return;
        }
        pendingAudioAction = action;
        requestPermissions(
            new String[]{Manifest.permission.RECORD_AUDIO},
            AUDIO_PERMISSION_REQUEST
        );
    }

    private void runAudioAction(String action) {
        if ("speech".equals(action)) {
            beginSpeechRecognition();
        } else if ("record".equals(action)) {
            beginRecording();
        }
    }

    private void beginSpeechRecognition() {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            callJavascript("onNativeSpeechError", "لا تتوفر خدمة التعرف على الكلام على الهاتف.");
            return;
        }

        releaseSpeechRecognizer();
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this);
        speechRecognizer.setRecognitionListener(new RecognitionListener() {
            @Override public void onReadyForSpeech(Bundle params) {}
            @Override public void onBeginningOfSpeech() {}
            @Override public void onRmsChanged(float rmsdB) {}
            @Override public void onBufferReceived(byte[] buffer) {}
            @Override public void onEndOfSpeech() {}
            @Override public void onEvent(int eventType, Bundle params) {}
            @Override public void onPartialResults(Bundle partialResults) {}

            @Override
            public void onError(int error) {
                callJavascript("onNativeSpeechError", speechErrorMessage(error));
                releaseSpeechRecognizer();
            }

            @Override
            public void onResults(Bundle results) {
                ArrayList<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches == null || matches.isEmpty()) {
                    callJavascript("onNativeSpeechError", "لم أسمع كلامًا واضحًا. جرّب مرة أخرى.");
                } else {
                    callJavascript("onNativeSpeechResult", matches.get(0));
                }
                releaseSpeechRecognizer();
            }
        });

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ar-EG");
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "ar-EG");
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false);
        try {
            speechRecognizer.startListening(intent);
        } catch (RuntimeException exception) {
            callJavascript("onNativeSpeechError", "تعذر بدء الإملاء الصوتي.");
            releaseSpeechRecognizer();
        }
    }

    private String speechErrorMessage(int error) {
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
            return "اسمح للتطبيق باستخدام الميكروفون من إعدادات الهاتف.";
        }
        if (error == SpeechRecognizer.ERROR_NETWORK
            || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT
            || error == SpeechRecognizer.ERROR_SERVER) {
            return "تعذر التعرف على الكلام. تحقق من خدمة الصوت أو اتصال الإنترنت.";
        }
        if (error == SpeechRecognizer.ERROR_NO_MATCH
            || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
            return "لم أسمع كلامًا واضحًا. جرّب مرة أخرى.";
        }
        return "تعذر التعرف على الكلام. جرّب مرة أخرى.";
    }

    private void beginRecording() {
        if (recorder != null) {
            callJavascript("onNativeRecordingError", "هناك تسجيل صوتي قيد التشغيل بالفعل.");
            return;
        }

        File recordingsDirectory = new File(getFilesDir(), "voice");
        if (!recordingsDirectory.exists() && !recordingsDirectory.mkdirs()) {
            callJavascript("onNativeRecordingError", "تعذر تجهيز مساحة حفظ التسجيلات.");
            return;
        }

        currentRecording = new File(recordingsDirectory, "memo_" + System.currentTimeMillis() + ".m4a");
        MediaRecorder newRecorder = new MediaRecorder();
        try {
            newRecorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            newRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            newRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            newRecorder.setMaxDuration(MAX_RECORDING_MILLISECONDS);
            newRecorder.setOnInfoListener((mediaRecorder, what, extra) -> {
                if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) {
                    finishRecording();
                }
            });
            newRecorder.setOutputFile(currentRecording.getAbsolutePath());
            newRecorder.prepare();
            newRecorder.start();
            recorder = newRecorder;
            callJavascript("onNativeRecordingStarted");
        } catch (IOException | RuntimeException exception) {
            newRecorder.release();
            currentRecording.delete();
            currentRecording = null;
            callJavascript("onNativeRecordingError", "تعذر بدء التسجيل. تحقق من إذن الميكروفون.");
        }
    }

    private void finishRecording() {
        if (recorder == null || currentRecording == null) {
            return;
        }

        File completedRecording = currentRecording;
        try {
            recorder.stop();
            recorder.release();
            recorder = null;
            currentRecording = null;
            callJavascript("onNativeRecordingFinished", completedRecording.getName());
        } catch (RuntimeException exception) {
            recorder.reset();
            recorder.release();
            recorder = null;
            currentRecording = null;
            completedRecording.delete();
            callJavascript("onNativeRecordingError", "لم يتم حفظ التسجيل. حاول تسجيل مقطع أطول.");
        }
    }

    private File findRecording(String recordingId) {
        if (recordingId == null || !recordingId.matches("memo_[0-9]+\\.m4a")) {
            return null;
        }
        return new File(new File(getFilesDir(), "voice"), recordingId);
    }

    private void playRecording(String recordingId) {
        File recording = findRecording(recordingId);
        if (recording == null || !recording.isFile()) {
            callJavascript("onNativePlaybackError", "لم يتم العثور على التسجيل الصوتي.");
            return;
        }

        releasePlayer();
        releaseAudioFocus();
        player = new MediaPlayer();
        player.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build());
        player.setVolume(1.0f, 1.0f);
        player.setOnCompletionListener(completedPlayer -> releasePlayer());
        player.setOnErrorListener((failedPlayer, what, extra) -> {
            releasePlayer();
            releaseAudioFocus();
            callJavascript("onNativePlaybackError", "تعذر تشغيل التسجيل الصوتي.");
            return true;
        });
        try {
            player.setDataSource(recording.getAbsolutePath());
            player.setOnPreparedListener(preparedPlayer -> {
                if (requestAudioFocus()) {
                    preparedPlayer.start();
                } else {
                    releasePlayer();
                    callJavascript("onNativePlaybackError", "التطبيق مشغول بصوت آخر. أوقفه ثم حاول مرة أخرى.");
                }
            });
            player.prepareAsync();
        } catch (IOException | RuntimeException exception) {
            releasePlayer();
            releaseAudioFocus();
            callJavascript("onNativePlaybackError", "تعذر تشغيل التسجيل الصوتي.");
        }
    }

    private void shareRecording(String recordingId) {
        File recording = findRecording(recordingId);
        if (recording == null || !recording.isFile()) {
            callJavascript("onNativeShareError", "لم يتم العثور على التسجيل الصوتي.");
            return;
        }

        Uri recordingUri;
        try {
            recordingUri = FileProvider.getUriForFile(
                this,
                getPackageName() + FILE_PROVIDER_AUTHORITY_SUFFIX,
                recording
            );
        } catch (IllegalArgumentException exception) {
            callJavascript("onNativeShareError", "تعذر تجهيز التسجيل للمشاركة.");
            return;
        }

        Intent shareIntent = new Intent(Intent.ACTION_SEND);
        shareIntent.setType("audio/*");
        shareIntent.putExtra(Intent.EXTRA_STREAM, recordingUri);
        shareIntent.setClipData(ClipData.newRawUri("تسجيل تاج ماستر", recordingUri));
        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        Intent chooser = Intent.createChooser(shareIntent, SHARE_CHOOSER_TITLE);
        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(chooser);
        } catch (ActivityNotFoundException exception) {
            callJavascript("onNativeShareError", "مفيش تطبيق على الهاتف يقدر يشارك التسجيل.");
        }
    }

    private boolean requestAudioFocus() {
        if (audioManager == null) {
            return true;
        }
        if (audioFocusChangeListener == null) {
            audioFocusChangeListener = focusChange -> {
                if (focusChange == AudioManager.AUDIOFOCUS_LOSS
                    || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
                    || focusChange == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
                    releasePlayer();
                    releaseAudioFocus();
                }
            };
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            android.media.AudioFocusRequest request = new android.media.AudioFocusRequest.Builder(
                AudioManager.AUDIOFOCUS_GAIN
            )
                .setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build())
                .setOnAudioFocusChangeListener(audioFocusChangeListener)
                .build();
            audioFocusRequest = request;
            return audioManager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        }
        return audioManager.requestAudioFocus(
            audioFocusChangeListener,
            AudioManager.STREAM_MUSIC,
            AudioManager.AUDIOFOCUS_GAIN
        ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void releaseAudioFocus() {
        if (audioManager == null) {
            return;
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O
            && audioFocusRequest instanceof android.media.AudioFocusRequest) {
            audioManager.abandonAudioFocusRequest((android.media.AudioFocusRequest) audioFocusRequest);
        } else if (audioFocusChangeListener != null) {
            audioManager.abandonAudioFocus(audioFocusChangeListener);
        }
        audioFocusRequest = null;
    }

    private void releaseSpeechRecognizer() {
        if (speechRecognizer != null) {
            speechRecognizer.destroy();
            speechRecognizer = null;
        }
    }

    private void releasePlayer() {
        if (player != null) {
            if (player.isPlaying()) {
                player.stop();
            }
            player.release();
            player = null;
        }
        releaseAudioFocus();
    }

    private void callJavascript(String callback, String value) {
        if (webView != null) {
            webView.evaluateJavascript(
                "window." + callback + "(" + JSONObject.quote(value) + ")",
                null
            );
        }
    }

    private void callJavascript(String callback) {
        if (webView != null) {
            webView.evaluateJavascript("window." + callback + "()", null);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != AUDIO_PERMISSION_REQUEST || pendingAudioAction == null) {
            return;
        }

        String action = pendingAudioAction;
        pendingAudioAction = null;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            runAudioAction(action);
        } else if ("speech".equals(action)) {
            callJavascript("onNativeSpeechError", "اسمح للتطبيق باستخدام الميكروفون للكتابة بالصوت.");
        } else {
            callJavascript("onNativeRecordingError", "اسمح للتطبيق باستخدام الميكروفون للتسجيل.");
        }
    }

    @Override
    protected void onDestroy() {
        if (recorder != null) {
            recorder.release();
            recorder = null;
        }
        releaseSpeechRecognizer();
        releasePlayer();
        releaseAudioFocus();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == BACKUP_FILE_CHOOSER_REQUEST) {
            if (backupFileCallback == null) {
                super.onActivityResult(requestCode, resultCode, data);
                return;
            }
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    ArrayList<Uri> uris = new ArrayList<>();
                    for (int i = 0; i < count; i++) {
                        uris.add(data.getClipData().getItemAt(i).getUri());
                    }
                    results = uris.toArray(new Uri[0]);
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            backupFileCallback.onReceiveValue(results);
            backupFileCallback = null;
            return;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    private void showToast(final String message) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
    }

    private String safeFileName(String filename) {
        if (filename == null || filename.trim().isEmpty()) {
            return "backup.json";
        }
        String cleaned = filename.replace("/", "-").replace("\\", "-").trim();
        return cleaned.isEmpty() ? "backup.json" : cleaned;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    private class AndroidBridge {
        @JavascriptInterface
        public void startSpeechRecognition() {
            runOnUiThread(() -> runWithAudioPermission("speech"));
        }

        @JavascriptInterface
        public void startRecording() {
            runOnUiThread(() -> runWithAudioPermission("record"));
        }

        @JavascriptInterface
        public void stopRecording() {
            runOnUiThread(MainActivity.this::finishRecording);
        }

        @JavascriptInterface
        public void playRecording(String recordingId) {
            runOnUiThread(() -> MainActivity.this.playRecording(recordingId));
        }

        @JavascriptInterface
        public void shareRecording(String recordingId) {
            runOnUiThread(() -> MainActivity.this.shareRecording(recordingId));
        }

        @JavascriptInterface
        public void saveBackup(final String filename, final String base64) {
            if (base64 == null || base64.isEmpty()) {
                showToast("النسخة الاحتياطية فاضية");
                return;
            }
            final byte[] bytes;
            try {
                bytes = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException error) {
                showToast("النسخة الاحتياطية مش سليمة");
                return;
            }
            runOnUiThread(() -> {
                try {
                    File dir = new File(getCacheDir(), "shared");
                    if (!dir.exists() && !dir.mkdirs()) {
                        showToast("مش عارف أجهز الملف");
                        return;
                    }
                    File file = new File(dir, safeFileName(filename));
                    FileOutputStream output = new FileOutputStream(file);
                    output.write(bytes);
                    output.close();

                    Uri uri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + FILE_PROVIDER_AUTHORITY_SUFFIX,
                            file);
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_STREAM, uri);
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(intent, "حفظ النسخة الاحتياطية"));
                } catch (Exception error) {
                    showToast("مش عارف أجهز الملف للمشاركة");
                }
            });
        }

        @JavascriptInterface
        public void deleteRecording(String recordingId) {
            runOnUiThread(() -> {
                File recording = findRecording(recordingId);
                if (recording != null && recording.exists() && !recording.delete()) {
                    callJavascript("onNativePlaybackError", "تعذر حذف التسجيل الصوتي.");
                }
            });
        }
    }
}
