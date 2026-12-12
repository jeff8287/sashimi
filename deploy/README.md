# 운영 배포

현재 수집기는 Google Chrome과 로컬 Codex CLI를 사용하므로, 첫 배포는 전용 Mac을 항상 켜진 collector/web 서버로 사용하는 것이 가장 간단합니다. 공개 BAND는 로그인 없는 headless Chrome으로 읽고, 멤버 전용 BAND만 로그인된 전용 Chrome 프로필이 필요합니다.

## Mac + Cloudflare Tunnel

1. 프로젝트에서 의존성을 설치하고 진단합니다.

   ```sh
   git clone https://github.com/jeff8287/sashimi.git
   cd sashimi
   npm install
   npm run doctor
   ```

2. 멤버 전용 BAND도 수집하려면 전용 Chrome을 열어 BAND에 로그인합니다. 이 프로필을 지우거나 일반 Chrome을 재사용하지 않습니다. 공개 BAND만 수집한다면 이 단계는 건너뜁니다.

   ```sh
   npm run chrome
   ```

3. 공개 모드 환경을 적용합니다. `.env.example`을 참고해 셸 또는 launchd 환경에 설정합니다.

   ```sh
   export SASHIMI_PUBLIC_READ_ONLY=1
   export SASHIMI_COLLECTION_HOURS=9,10
   export SASHIMI_EXPOSE_RAW_NOTICES=0
   ```

4. 조회 서버와 자동 수집 작업을 설치합니다. 조회 서버를 수동으로 띄운 상태라면 먼저 `Ctrl-C`로 종료합니다.

   ```sh
   npm run install-server
   npm run install-agent
   ```

   `install-server`는 조회 서버를 로그인 후 자동 시작하고, `install-agent`는 `SASHIMI_COLLECTION_HOURS`에 적은 시각(KST)마다 수집합니다. 공개 BAND 4곳은 시세를 07시~09시 30분 사이에 올리므로 09시와 10시를 씁니다. Mac이 잠자기에서 깨어난 경우에도 launchd가 누락된 오늘 슬롯을 보충합니다.

5. Cloudflare에서 Named Tunnel을 만든 뒤 `deploy/cloudflared.config.yml.example`을 실제 값으로 복사해 설정합니다. 운영용은 Quick Tunnel이 아니라 Named Tunnel을 사용합니다.

   ```sh
   brew install cloudflared
   cloudflared tunnel login
   cloudflared tunnel create sashimi
   cloudflared tunnel route dns sashimi prices.example.com
   cloudflared tunnel run sashimi
   ```

   `prices.example.com`은 Cloudflare에 연결된 본인 도메인으로 바꿉니다. 이후 해당 주소가 공개 조회 링크가 됩니다. 초대된 사람만 보게 하려면 해당 hostname에 Cloudflare Access 정책을 추가합니다. Tunnel도 Mac 재부팅 후 자동으로 실행하려면 cloudflared를 별도 launchd/service로 등록해야 합니다.

## 운영 점검

- `GET /api/health`: 서버와 마지막 수집 상태
- `GET /api/dashboard?date=YYYY-MM-DD`: 공개 가격 데이터
- `POST /api/collect`: 공개 모드에서는 항상 거부되며, 방문자가 수집을 시작할 수 없습니다.
- DB와 BAND 프로필은 `SASHIMI_DATA_DIR` 아래에 있으므로 이 디렉터리를 백업합니다.
- Mac이 꺼지면 수집되지 않습니다. BAND 로그인이 만료되면 멤버 전용 BAND만 수집되지 않습니다. 대시보드의 마지막 갱신 시각을 확인하는 모니터링을 추가하는 것이 좋습니다.
- 비공개 BAND 게시글을 공개 가격 서비스로 재배포하기 전에는 상회 운영자 동의와 BAND 이용약관·개인정보 관련 검토가 필요합니다. 원문을 공개하지 않아도 출처와 가격의 공개 범위는 확인해야 합니다.

## VPS/Docker 이전 시

웹 서버와 수집 worker를 분리하고, SQLite 파일과 로그인된 Playwright/BAND 프로필을 영구 볼륨에 보존해야 합니다. 서버리스 배포보다는 단일 VPS 또는 Docker Compose가 현재 구조에 맞습니다. Codex CLI 인증도 서버에서 비대화형으로 동작하도록 별도 구성하거나 API 호출 방식으로 교체해야 합니다.
