package app.gagyebu;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.app.job.JobScheduler;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * 분석용 기록. 알림 연결·앱 시작·지킴이 작업 같은 사건을 시각과 함께 최근 300개까지 남깁니다.
 * 알림 내용은 남기지 않고 보낸 앱 이름(패키지)만 남깁니다. 사용자가 '분석용 로그 보내기'를 누를 때만 밖으로 나갑니다.
 */
final class DiagLog {
    private static final String PREF = "gagyebu_diag";
    private static final String KEY = "events";
    private static final int MAX = 300;
    /** 이 프로세스에서 처음 남기는 기록 앞에 'proc'(앱 프로세스 시작)을 넣음 */
    private static boolean procLogged = false;

    private DiagLog() {
    }

    static synchronized void add(Context c, String ev, String detail) {
        try {
            SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            JSONArray a;
            try {
                a = new JSONArray(p.getString(KEY, "[]"));
            } catch (JSONException e) {
                a = new JSONArray();
            }
            long now = System.currentTimeMillis();
            if (!procLogged) {
                procLogged = true;
                a.put(new JSONObject().put("t", now).put("ev", "proc"));
            }
            JSONObject o = new JSONObject().put("t", now).put("ev", ev);
            if (detail != null && !detail.isEmpty()) o.put("d", detail);
            a.put(o);
            while (a.length() > MAX) a.remove(0);
            p.edit().putString(KEY, a.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    /** 15분 지킴이 작업이 돈 횟수·마지막 시각 (사건 기록에는 연결이 끊겼을 때만 남김) */
    static synchronized void jobRan(Context c) {
        try {
            SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            p.edit().putLong("jobLast", System.currentTimeMillis()).putInt("jobRuns", p.getInt("jobRuns", 0) + 1).apply();
        } catch (Exception ignored) {
        }
    }

    private static final String[] REASONS = {"UNKNOWN", "EXIT_SELF", "SIGNALED", "LOW_MEMORY", "CRASH", "CRASH_NATIVE", "ANR",
            "INITIALIZATION_FAILURE", "PERMISSION_CHANGE", "EXCESSIVE_RESOURCE_USAGE", "USER_REQUESTED", "USER_STOPPED",
            "DEPENDENCY_DIED", "OTHER", "FREEZER", "PACKAGE_STATE_CHANGE", "PACKAGE_UPDATED"};

    /** 분석용으로 앱 본체 상태를 한데 모음 (JSON) */
    static String snapshot(Context c, String webVer) {
        JSONObject o = new JSONObject();
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            o.put("versionName", pi.versionName).put("versionCode", pi.getLongVersionCode());
            o.put("device", Build.MANUFACTURER + " " + Build.MODEL).put("sdk", Build.VERSION.SDK_INT);
            o.put("webServed", webVer == null || webVer.isEmpty() ? "built-in" : webVer);
            o.put("listenerAllowed", ListenerWatch.allowed(c)).put("listenerConnected", PayNotificationListener.connected);
            JobScheduler js = c.getSystemService(JobScheduler.class);
            o.put("watchScheduled", js != null && js.getPendingJob(ListenerWatch.JOB_ID) != null);
            SharedPreferences p = c.getSharedPreferences(PREF, Context.MODE_PRIVATE);
            o.put("watchRuns", p.getInt("jobRuns", 0)).put("watchLast", p.getLong("jobLast", 0));
            PowerManager pm = c.getSystemService(PowerManager.class);
            if (pm != null) o.put("batteryUnrestricted", pm.isIgnoringBatteryOptimizations(c.getPackageName()));
            UsageStatsManager us = c.getSystemService(UsageStatsManager.class);
            if (us != null) o.put("standbyBucket", us.getAppStandbyBucket());
            o.put("pendingNotifs", PendingStore.count(c));
            try {
                o.put("ota", new JSONObject(Ota.status(c, webVer == null ? "" : webVer)));
            } catch (Exception ignored) {
            }
            // 앱이 언제, 왜 꺼졌는지 (안드로이드 11 이상: 자기 앱 기록은 권한 없이 읽을 수 있음)
            JSONArray exits = new JSONArray();
            if (Build.VERSION.SDK_INT >= 30) {
                ActivityManager am = c.getSystemService(ActivityManager.class);
                List<ApplicationExitInfo> list = am == null ? null : am.getHistoricalProcessExitReasons(c.getPackageName(), 0, 40);
                if (list != null) for (ApplicationExitInfo x : list) {
                    int r = x.getReason();
                    exits.put(new JSONObject()
                            .put("t", x.getTimestamp())
                            .put("process", x.getProcessName())
                            .put("reason", r >= 0 && r < REASONS.length ? REASONS[r] : String.valueOf(r))
                            .put("status", x.getStatus())
                            .put("importance", x.getImportance())
                            .put("desc", x.getDescription() == null ? "" : x.getDescription()));
                }
            }
            o.put("exits", exits);
            JSONArray ev;
            synchronized (DiagLog.class) {
                try {
                    ev = new JSONArray(p.getString(KEY, "[]"));
                } catch (JSONException e) {
                    ev = new JSONArray();
                }
            }
            o.put("events", ev);
        } catch (Exception e) {
            try {
                o.put("error", String.valueOf(e));
            } catch (JSONException ignored) {
            }
        }
        return o.toString();
    }
}
