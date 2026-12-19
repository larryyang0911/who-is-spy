export class GameError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'GameError';
  }
}

export const E = {
  roomNotFound: () => new GameError('ROOM_NOT_FOUND', '找不到這個房間，請確認房間代碼'),
  roomFull: () => new GameError('ROOM_FULL', '房間人數已滿'),
  notInRoom: () => new GameError('NOT_IN_ROOM', '你目前不在任何房間'),
  badSession: () => new GameError('BAD_SESSION', '連線憑證無效，請重新加入房間'),
  notHost: () => new GameError('NOT_HOST', '只有房主可以進行這個操作'),
  notLobby: () => new GameError('NOT_IN_LOBBY', '遊戲已開始，無法進行這個操作'),
  notPlaying: () => new GameError('NOT_PLAYING', '遊戲尚未開始'),
  notEnoughPlayers: () => new GameError('NOT_ENOUGH_PLAYERS', '至少需要 2 位玩家才能開始'),
  notEnoughPlayersImpostor: () => new GameError('NOT_ENOUGH_PLAYERS', '臥底模式至少需要 3 位玩家'),
  notParticipant: () => new GameError('NOT_PARTICIPANT', '你這回合是觀戰者，下一回合再加入吧'),
  cannotVoteSelf: () => new GameError('CANNOT_VOTE_SELF', '不能投給自己'),
  invalidVoteTarget: () => new GameError('INVALID_VOTE_TARGET', '這位玩家不在本回合中'),
  answerTooClose: () => new GameError('ANSWER_TOO_CLOSE', '這個回答太接近答案了，換個說法吧，別讓臥底猜到！'),
  notLastChance: () => new GameError('NOT_LAST_CHANCE', '只有被抓到的臥底可以猜答案'),
  notAllReady: () => new GameError('NOT_ALL_READY', '還有玩家尚未準備'),
  wrongPhase: () => new GameError('WRONG_PHASE', '現在不能進行這個操作'),
  notSetter: () => new GameError('NOT_SETTER', '只有出題者可以進行這個操作'),
  setterCannot: () => new GameError('SETTER_CANNOT', '出題者不能提問或猜答案'),
  modeNotAllowed: () => new GameError('MODE_NOT_ALLOWED', '本房間未開放這種提問方式'),
  emptyText: () => new GameError('EMPTY_TEXT', '內容不能是空白'),
  invalidAnswer: () => new GameError('INVALID_ANSWER', '答案至少要包含一個文字或數字'),
  questionNotFound: () => new GameError('QUESTION_NOT_FOUND', '找不到這個問題'),
  alreadyReplied: () => new GameError('ALREADY_REPLIED', '這個問題已經回覆過了'),
  tooManyPending: () => new GameError('TOO_MANY_PENDING', '你還有 3 個問題等待回覆，請稍候'),
  roundLimit: () => new GameError('ROUND_LIMIT', '本回合的提問或猜測次數已達上限'),
  alreadyCorrect: () => new GameError('ALREADY_CORRECT', '你已經猜對了，等待其他玩家吧'),
  duplicateGuess: () => new GameError('DUPLICATE_GUESS', '你已經猜過這個答案了'),
  noGuessesLeft: () => new GameError('NO_GUESSES_LEFT', '你本回合的猜測次數已用完'),
  invalidPayload: (detail?: string) =>
    new GameError('INVALID_PAYLOAD', detail ? `資料格式錯誤：${detail}` : '資料格式錯誤'),
  rateLimited: () => new GameError('RATE_LIMITED', '操作太頻繁了，請稍候再試'),
  invalidSettings: () => new GameError('INVALID_SETTINGS', '設定值不正確'),
  tooFewForMax: () => new GameError('MAX_BELOW_CURRENT', '人數上限不能低於目前的玩家人數'),
};
