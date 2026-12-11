# 노량진 시세판

개인용 로컬 가격 수집기입니다. BAND의 최근 가격 게시글을 읽어 품목별 원/kg 가격을 한 화면에 정리합니다.

## 시작하기

```sh
npm install
npm run doctor
npm start
```

브라우저에서 `http://127.0.0.1:4317`을 열면 됩니다.

## 한 번만 할 설정

공개 BAND 4곳(참조은수산, 윤호수산, 성전물산, 줄포상회)은 설정 없이 수집됩니다. 수집할 때마다 프로필이 없는 headless Chrome을 잠깐 띄워 로그인하지 않은 방문자에게 보이는 게시글을 읽습니다. Google Chrome만 설치돼 있으면 되고, 다른 위치의 Chrome은 `SASHIMI_CHROME_BIN`으로 지정합니다.

서울수산과 OK삼양물산 같은 멤버 전용 BAND는 `enabled: false`로 꺼 두었습니다. 다시 수집하려면 `config/sources.json`에서 `enabled`를 켜고 전용 Chrome을 준비합니다.

1. `npm run chrome`으로 전용 Chrome 프로필을 엽니다.
2. BAND에 로그인하고 해당 밴드에 가입합니다.

전용 Chrome이 꺼져 있거나 로그인이 만료되면 멤버 전용 BAND만 실패로 기록되고, 공개 BAND의 수집과 발행은 그대로 진행됩니다.

수집기는 밴드 페이지를 열고 스크롤하되, 화면 글자 대신 BAND 웹이 받아오는 게시글 API 응답(`get_posts`, `get_posts_and_announcements`)을 읽습니다. 그래서 `...더보기`를 펼치지 않아도 본문 전체, 정확한 작성 시각, 원본 사진 주소를 얻습니다. BAND는 선택한 목표 날짜의 게시글을 최신순으로 탐색하며, 날짜가 더 오래된 글을 만나면 해당 BAND 탐색을 멈춥니다. 기본 목표 날짜는 한국 시간 기준 오늘이며, CLI에서는 `npm run collect -- --date 2026-07-26`처럼 지정할 수 있습니다. 최근 며칠을 한꺼번에 채우려면 `npm run collect -- --days 7`(끝 날짜는 `--date`, 기본 오늘)을 씁니다. 이때 BAND마다 피드를 한 번만 스크롤해 모든 날짜의 글을 모으고, 날짜별 GPT 판독은 동시에 진행합니다. 실행 기록은 날짜마다 따로 남습니다. 게시글 전체를 읽은 뒤 가격 줄만 정제하므로 게시글이 공지로 표시되지 않아도 수집됩니다. 현재 수집하는 밴드는 참조은수산, 윤호수산, 성전물산, 줄포상회 4개이며, 서울수산·OK삼양물산·여수상회·도시어부·믿음수산은 `config/sources.json`에서 `enabled: false`로 꺼 두었습니다.

로그인하지 않은 방문자에게는 밴드 피드의 최신 20개 글만 내려옵니다. 공개 BAND에서 목표 날짜의 글이 그보다 뒤에 있으면, 수집기는 게시글 번호를 하나씩 내려가며 각 게시글 주소(`.../post/<번호>`)를 열어 이어서 읽습니다. 글이 많은 밴드의 지난 날짜를 채울 때는 게시글 하나당 몇 초가 걸립니다.

서울수산(`band-seoul`, 현재 수집 대상에서 제외)은 단가표를 이미지로, 그것도 전날 밤에 올립니다. 그래서 이 소스에는 두 가지 옵션을 켭니다.

- `priceDateFromText`: 제목의 `9/24` 같은 날짜가 게시일 또는 그 다음 날이면 그 날짜의 시세로 봅니다. 이 소스는 목표 날짜 하루 전 글까지 탐색합니다.
- `imageText`: 제목에 단가·시세가 있는 글의 사진을 Codex CLI `gpt-6-astra`(low)로 표 텍스트로 옮긴 뒤 원문 뒤에 `[이미지 단가표 판독]`으로 붙입니다. 이후 과정은 텍스트 글과 같은 GPT 배치와 근거 문장 검증을 거칩니다. 이미지 파일은 판독 직후 지우고, 판독 텍스트만 7일간 캐시합니다(`SASHIMI_OCR_MODEL`, `SASHIMI_OCR_REASONING_EFFORT`로 변경 가능).

서울수산은 비공개 밴드이고 단가표 전체의 외부 공개 자제를 요청하므로 로컬 대시보드에만 표시합니다.

대시보드의 `조회·수집 날짜`를 바꾸고 `지금 수집`을 누르면 해당 날짜의 글만 다시 수집합니다.

수집은 `npm run collect`로 수동 실행할 수 있고, `npm run install-agent`는 기본적으로 06시 KST 한 번의 launchd 작업을 설치·활성화합니다. `SASHIMI_COLLECTION_HOURS=9,10`처럼 설정하면 수집 시각을 바꾸거나 슬롯을 추가할 수 있습니다. 공개 BAND 4곳은 시세를 07시~09시 30분 사이에 올리므로 발행용으로는 09시 이후 슬롯이 맞습니다. 이 작업은 5분마다 누락된 당일 슬롯만 확인하므로 Mac이 절전에서 깨어난 뒤에도 보충 수집하며, 공개 소스가 하나라도 실패한 수집은 30분 간격으로 다시 시도합니다. 로그인이 필요한 소스만 실패한 경우에는 다음 슬롯에서 다시 읽습니다. 공개 링크를 상시 운영할 때는 `npm run install-server`로 조회 서버도 로그인 후 자동 시작하게 합니다.

기본 수집은 먼저 모든 BAND의 게시글 원문을 확보한 뒤, 모든 상회의 가격 게시글을 하나의 전역 배치로 Codex CLI `gpt-5.6-terra`의 **low** 추론 강도에 보내 품목·등급·원산지·크기·원/kg을 추출합니다. 배치 결과에는 상회와 게시글을 합친 전역 ID를 강제해 출처가 섞이지 않게 하며, 배치 실패 시 게시글별로 재시도합니다. Codex CLI 호출(가격 판독·이미지 판독)은 동시에 최대 4개까지 실행하며 `SASHIMI_CODEX_CONCURRENCY`로 바꿀 수 있습니다. 서울수산 이미지 판독은 다음 BAND를 읽는 동안 함께 진행됩니다. 손질비·배송비·포장비는 후처리 검증에서 제외하고, 근거 문장이 원문에 없는 결과와 애매한 행은 검토 목록으로 보냅니다. GPT를 끄고 예전 규칙 파서를 임시로 사용하려면 `SASHIMI_CODEX_ENABLED=0 SASHIMI_DETERMINISTIC_FALLBACK=1 npm run collect`를 사용합니다. 기본 모드에서는 GPT 실패 시 잘못된 규칙 결과를 자동 게시하지 않습니다.

Luna 전환 전에는 이미 저장된 동일 날짜 원문으로 Terra low와 Luna low를 그림자 비교할 수 있습니다. 이 명령은 대시보드 가격이나 GitHub Pages를 바꾸지 않고, 두 모델의 일치·누락·추가 행만 출력합니다.

```sh
npm run evaluate-parser -- --date 2026-07-27
```

파서 교체 전의 잘못된 가격을 숨기고 처음부터 다시 채우려면 `npm run rebuild`를 실행합니다. 새 수집이 성공한 뒤 기존 행과 검토 항목을 삭제하지 않고 보관 처리하며, 새 GPT 결과만 대시보드에 활성화합니다.

대시보드는 선택한 날짜의 수집 상태만 표시합니다. 확정된 kg 가격은 최저가 비교에 사용하고, 중량과 총액은 있지만 kg당 가격으로 확정할 수 없는 거래는 별도의 `참고 거래` 영역에서 원/kg를 `—`로 둔 채 `6.6kg 반오로시 포함 72,600원`처럼 표시합니다. `참고 거래 표시`로 이 영역만 숨길 수 있으며, 상회별 보기에서도 확정 가격과 참고 거래를 분리합니다. 하단 참고·제외 사유에는 해당 날짜의 최신 수집 실행에서 생긴 항목만 노출됩니다.

최근 7일은 `발행된 시세` 리본에서 한눈에 확인할 수 있습니다. 확정·참고 건수가 있는 날짜만 선택할 수 있고, 자료가 없는 날짜는 비활성화됩니다.

## 보관과 공개 범위

- 기본 대시보드는 loopback(`127.0.0.1`)에서만 열리며, 공개 배포 시에도 Cloudflare Tunnel이 이 로컬 주소에 연결됩니다.
- 사진, 가격 형식이 없는 게시글, 전화번호, URL은 저장하지 않습니다.
- 정제된 가격 게시글 원문은 7일 뒤 자동 삭제합니다.
- GitHub Pages 발행과 공개 읽기 전용 서버에는 `config/sources.json`에서 `"public": true`로 표시한 소스만 나갑니다. 로그인하지 않아도 게시글이 보이는 공개 BAND인 참조은수산, 윤호수산, 성전물산, 줄포상회 4곳에 이 표시가 있습니다.
- 서울수산(로그인 필요)과 OK삼양물산(멤버 전용)처럼 표시가 없는 소스는 가격, 게시글 주소, 상회 이름, 좌판 그림 모두 로컬 대시보드에만 나옵니다. 새로 추가한 소스도 표시를 넣기 전까지는 발행되지 않습니다.

## 공개 배포

현재 구조는 Chrome과 Codex CLI가 있는 Mac에서 수집하고, 읽기 전용 웹만 공개하는 형태가 적합합니다. `SASHIMI_PUBLIC_READ_ONLY=1`을 켜면 방문자는 가격 조회만 할 수 있고 `/api/collect`를 호출할 수 없습니다. 공개 모드에서는 원문 게시글도 API에서 제외됩니다. Cloudflare Named Tunnel로 `http://127.0.0.1:4317`을 도메인에 연결하려면 [deploy/README.md](deploy/README.md)를 참고하세요.

운영 환경 변수 예시는 [.env.example](.env.example)에 있습니다. BAND 로그인 프로필과 SQLite 파일을 VPS로 옮길 때는 영구 볼륨이 필요하며, Codex CLI 인증도 서버용으로 별도 구성해야 합니다.

## GitHub Pages 정적 발행

> 발행 대상은 공개 BAND 4곳(참조은수산, 윤호수산, 성전물산, 줄포상회)입니다. 멤버 전용이거나 로그인이 필요한 BAND를 `"public": true`로 바꾸려면 먼저 상인 동의를 받으세요.

Mac에서 기존 방식으로 수집·Codex 분석을 실행한 뒤, 정제된 데이터만 `sashimi-price` 저장소에 push할 수 있습니다. 발행 주소는 `https://<사용자명>.github.io/sashimi-price/`입니다. 이 단계는 OpenAI API를 호출하지 않고 현재 로그인된 Codex CLI 구독을 그대로 사용합니다.

1. GitHub에 `sashimi-price` 공개 저장소를 만들고 Mac에 clone합니다. GitHub Pages 설정에서 `main` 브랜치의 루트(`/`)를 발행 대상으로 선택합니다.
2. 먼저 `npm run export -- --out /tmp/sashimi-pages`로 정적 결과를 확인합니다.
3. Pages 저장소 경로를 설정하고 `npm run publish`를 실행하면 정적 파일을 복사하고 commit/push합니다.

```sh
export SASHIMI_PAGES_REPO_DIR=/path/to/sashimi-price
export SASHIMI_PAGES_BRANCH=main
npm run publish
```

매일 자동 발행하려면 아래 환경변수를 설정한 뒤 `npm run install-agent`를 다시 실행합니다. 예약 수집, `npm run collect`, 로컬 대시보드의 `지금 수집` 모두 공개 소스 4곳의 수집과 판독이 성공한 경우에만 바로 발행하며, 이미 발행된 결과는 다시 commit하지 않습니다. 서울수산처럼 로그인이 필요한 소스가 실패해도 발행은 진행됩니다. 자동 발행은 `SASHIMI_PUBLISH_ON_SUCCESS=1`과 `SASHIMI_PAGES_REPO_DIR`가 모두 지정된 경우에만 동작하며, 옆 폴더를 자동으로 찾지 않습니다.

```sh
export SASHIMI_PUBLIC_READ_ONLY=1
export SASHIMI_PUBLISH_ON_SUCCESS=1
export SASHIMI_PAGES_REPO_DIR=/path/to/sashimi-price
export SASHIMI_PAGES_BRANCH=main
npm run install-agent
```

GitHub Pages에는 품목·조건·원산지·크기·가격·상회·출처 링크와 정제된 상태만 올라갑니다. BAND 원문, Chrome 프로필, Codex 인증 정보는 Pages 저장소에 복사하지 않습니다. Mac이 꺼져 있으면 사이트는 마지막 발행본을 계속 보여주지만, 새 수집·발행은 다음 실행 때까지 멈춥니다.
