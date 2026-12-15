import { describe, expect, it } from 'vitest';
import { chromeIntent, inApp, payHintApp, payMobile } from '../src/lib/inapp.ts';

describe('앱 안 브라우저 알아보기', () => {
  it('카카오톡·인스타그램·페이스북·네이버 앱 안 브라우저를 알아본다', () => {
    expect(inApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0')).toBe('kakao');
    expect(inApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0')).toBe('instagram');
    expect(inApp('Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0]')).toBe('facebook');
    expect(inApp('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/129.0 Mobile Safari/537.36 NAVER(inapp; search; 2000; 12.0.0)')).toBe('naver');
    expect(inApp('Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 Version/4.0 Chrome/129.0 Mobile Safari/537.36')).toBe('other');
  });
  it('보통 브라우저는 그대로 둔다', () => {
    expect(inApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBeNull();
    expect(inApp('Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0 Mobile Safari/537.36')).toBeNull();
    expect(inApp('Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36')).toBeNull();
  });
  it('스레드 앱(Barcelona)을 인스타그램과 따로 알아본다', () => {
    expect(inApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 350.0.0.0 (iPhone15,3; iOS 18_0; ko_KR)')).toBe('threads');
    expect(inApp('Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 Version/4.0 Chrome/129.0 Mobile Safari/537.36 Barcelona 350.0.0.0 Android')).toBe('threads');
    expect(payHintApp('threads')).toBe(true);
    expect(payHintApp('instagram')).toBe(true);
    expect(payHintApp('facebook')).toBe(true);
    expect(payHintApp('kakao')).toBe(false);
    expect(payHintApp(null)).toBe(false);
  });
});

describe('결제창이 휴대폰용으로 뜨는 기기인지', () => {
  it('아이폰·안드로이드 휴대폰(앱 안 브라우저 포함)은 휴대폰 — 이름만 받는다', () => {
    expect(payMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')).toBe(true);
    expect(payMobile('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0')).toBe(true);
    expect(payMobile('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36')).toBe(true);
    expect(payMobile('Mozilla/5.0 (Linux; Android 14; SM-S921N; wv) AppleWebKit/537.36 Version/4.0 Chrome/129.0 Mobile Safari/537.36 KAKAOTALK 10.9.0')).toBe(true);
  });
  it('컴퓨터와 애매한 기기(안드로이드 태블릿 · 컴퓨터처럼 보이는 아이패드)는 세 칸을 다 받는다', () => {
    expect(payMobile('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36')).toBe(false);
    expect(payMobile('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15')).toBe(false);
    expect(payMobile('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36')).toBe(false);
  });
});

describe('안드로이드에서 크롬으로 여는 주소', () => {
  it('결과 주소(#/r?…)를 그대로 싣고 맨 뒤에 #Intent를 붙인다', () => {
    const u = chromeIntent('https://mgsaju.io.kr/?utm_source=ig#/r?y=1990&m=1');
    expect(u.startsWith('intent://mgsaju.io.kr/?utm_source=ig#/r?y=1990&m=1#Intent;scheme=https;package=com.android.chrome;')).toBe(true);
    expect(u.endsWith(';end')).toBe(true);
    expect(u.lastIndexOf('#')).toBe(u.indexOf('#Intent;'));
  });
});
