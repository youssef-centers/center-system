import io
p = 'tools/build.mjs'
s = io.open(p, encoding='utf-8').read()

def rep(old, new, label):
    global s
    n = s.count(old)
    assert n == 1, '%s: found %d' % (label, n)
    s = s.replace(old, new)
    print('ok', label)

# boot override: with no network, come back into the attendance screen from the device
rep("""      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) { renderLogin(); }
  };""",
"""      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) {
      if (isNetErr(e) && window.OfflineAtt && window.OfflineAtt.restoreSession()) { await renderPage(); return; }
      renderLogin();
    }
  };""", 'boot override')

# login override: keep the offline session, and never show a raw English error
rep("""      const m = await api('/api/auth/me'); state.center = m.center;
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) { toast(e.message, true); }""",
"""      const m = await api('/api/auth/me'); state.center = m.center;
      if (window.OfflineAtt) window.OfflineAtt.saveSession({ user: r.user, center: m.center });
      await window.DEMO.loadSettings();
      await renderPage();
    } catch (e) { toast(uiError(e), true); }""", 'login override')

# logout override: forget the offline session too
rep("""    try { await window.DEMO.api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {}
    state.user = null; state.csrf = '';
    renderLogin();""",
"""    try { await window.DEMO.api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch (e) {}
    if (window.OfflineAtt) window.OfflineAtt.clearSession();
    state.user = null; state.csrf = '';
    renderLogin();""", 'logout override')

# register-screen error, also through the Arabic mapper
rep("      toast(err.message, true);", "      toast(uiError(err), true);", 'register error')

io.open(p, 'w', encoding='utf-8').write(s)
print('written')
