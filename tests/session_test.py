"""
SHM Billing — "stay logged in until Log out" (LOCAL TEST SERVER ONLY). Uses the test shop (shop 1).
The app forgets its session when it is closed / the phone restarts: the phone's login token must log it back in.
Usage: python tests/session_test.py
"""
import sys
import requests
import shmlic
from license_test import Dev, db, API

R = []
def check(ok, name, info=''):
    R.append(bool(ok)); print(('  PASS ' if ok else '  FAIL ') + name + (f'  [{info}]' if info and not ok else ''))
OWNER = '482913'
SID = 'shm_sid'; LOGIN = 'shm_login'   # local http names (https adds __Host-)

def set_login(sess, val):
    for c in list(sess.cookies):
        if c.name == LOGIN: sess.cookies.clear(c.domain, c.path, c.name)
    sess.cookies.set(LOGIN, val)

def restart(dev):
    """app closed / phone restarted: the session cookie is gone, the device + login cookies stay"""
    dev.s.cookies.pop(SID, None)
    dev.csrf = dev.s.get(API, params={'r': 'auth/me'}).json().get('csrf', '')
    return dev.get('auth/me').json()

def main():
    db("DELETE FROM s1_login_attempts")
    print('\n[1] Logged in stays logged in')
    a = Dev(shmlic.KEY, install='sess-phone-A'); r = a.login(shmlic.PHONE, OWNER)
    check(r.status_code == 200 and a.s.cookies.get(LOGIN), 'login gives this phone a login token (httponly cookie)')
    check(db(f"SELECT COUNT(*) FROM shop_devices WHERE login_hash IS NOT NULL AND login_hash <> '{a.s.cookies.get(LOGIN)}'") != '0', 'only a hash of the token is saved on the server')
    me = restart(a)
    check(me.get('user') is not None, 'app closed + opened again → still logged in (no password)', me)
    check(a.get('bills', f='today').status_code == 200 and a.post('auth/pass-check', {'password': OWNER}).status_code == 200, 'reads + writes work after the restart (security token refreshed)')
    db("UPDATE shop_devices SET last_used = NOW() - INTERVAL 40 DAY WHERE shop_id = 1")
    check(restart(a).get('user') is not None, 'still logged in after a long time (no 12-hour / 7-day limit)')

    print('\n[2] Log out = really out')
    a.post('auth/logout')
    check(restart(a).get('user') is None, 'after "Log out" the app asks for the password again')
    check(not a.s.cookies.get(LOGIN), 'the login token cookie is removed')

    print('\n[3] The token cannot be misused')
    a.login(shmlic.PHONE, OWNER); tok = a.s.cookies.get(LOGIN)
    b = Dev(shmlic.KEY, install='sess-phone-B'); set_login(b.s, tok)
    check(restart(b).get('user') is None, "the token copied to ANOTHER phone does not log it in")
    c = shmlic.raw_session(); c.cookies.set(LOGIN, tok)
    check(c.get(API, params={'r': 'bills', 'f': 'all'}).status_code in (401, 403), 'the token without the phone (device) opens nothing')
    set_login(a.s, 'f' * 64)
    check(restart(a).get('user') is None, 'a made-up token does not log in')
    set_login(a.s, tok); check(restart(a).get('user') is not None, '(the real token on its own phone still works)')

    print('\n[4] Password change / phone removed end it')
    b.login(shmlic.PHONE, OWNER)
    x = b.post('auth/password', {'old': OWNER, 'new': 'tmp@99881'})
    check(x.status_code == 200 and restart(b).get('user') is not None, 'the phone that changed the password stays logged in')
    check(restart(a).get('user') is None, 'every OTHER phone is logged out (even with its token)')
    b.post('auth/password', {'old': 'tmp@99881', 'new': OWNER})
    a.login(shmlic.PHONE, OWNER)
    dev_a = a.act.json()['device']
    check(b.post('devices/remove', {'id': dev_a, 'password': OWNER}).status_code == 200, 'owner removes phone A in "Phone app & devices"')
    check(restart(a).get('user') is None and a.get('bills', f='all').status_code == 403, 'removed phone is out (needs the license key again)')
    b.post('auth/logout')

    print(f'\n{sum(R)} passed, {len(R) - sum(R)} failed'); sys.exit(0 if all(R) else 1)

if __name__ == '__main__':
    main()
