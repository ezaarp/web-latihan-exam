import React, { useState, useEffect, useRef } from 'react';
import { questions } from './data/questions';

// Helper to shuffle array
function shuffleArray(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Smart prepare question to handle option randomization safely
function prepareQuestion(q, shuffleOptions) {
  const hasAboveBelow = q.options.some(opt => 
    /above|below|all of the|none of the/i.test(opt)
  ) || q.options.length <= 2;

  const displayOptions = q.options.map((opt, idx) => ({ text: opt, originalIdx: idx }));

  if (!shuffleOptions || hasAboveBelow) {
    return { ...q, displayOptions };
  }

  return {
    ...q,
    displayOptions: shuffleArray(displayOptions)
  };
}

// Confetti Particle Generator Component
function ConfettiCanvas({ active }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animationFrameId;

    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#6366f1', '#a855f7', '#ec4899', '#22c55e', '#f59e0b', '#3b82f6'];
    const particles = Array.from({ length: 100 }, () => ({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height - canvas.height,
      r: Math.random() * 5 + 3,
      d: Math.random() * canvas.height,
      color: colors[Math.floor(Math.random() * colors.length)],
      tilt: Math.random() * 10 - 5,
      tiltAngleIncremental: Math.random() * 0.07 + 0.02,
      tiltAngle: 0
    }));

    function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      let activeParticles = 0;

      particles.forEach((p) => {
        p.tiltAngle += p.tiltAngleIncremental;
        p.y += (Math.cos(p.d) + 3 + p.r / 2) / 2;
        p.x += Math.sin(p.tiltAngle);
        p.tilt = Math.sin(p.tiltAngle - p.r / 2) * 12;

        if (p.y <= canvas.height) {
          activeParticles++;
        } else {
          p.x = Math.random() * canvas.width;
          p.y = -20;
          p.tilt = Math.random() * 10 - 5;
        }

        ctx.beginPath();
        ctx.lineWidth = p.r;
        ctx.strokeStyle = p.color;
        ctx.moveTo(p.x + p.tilt + p.r / 2, p.y);
        ctx.lineTo(p.x + p.tilt, p.y + p.tilt + p.r / 2);
        ctx.stroke();
      });

      if (activeParticles > 0) {
        animationFrameId = requestAnimationFrame(draw);
      }
    }

    draw();

    const handleResize = () => {
      if (canvas) {
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
      }
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 9999
      }}
    />
  );
}

export default function App() {
  // Theme state
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'dark';
  });

  // Navigation and mode states
  const [currentView, setCurrentView] = useState('dashboard'); // dashboard | quiz | results | study
  const [quizMode, setQuizMode] = useState('practice'); // practice | exam
  const [randomizeQuestions, setRandomizeQuestions] = useState(true);
  const [randomizeChoices, setRandomizeChoices] = useState(true);
  const [practiceIncorrectOnly, setPracticeIncorrectOnly] = useState(false);

  // Active quiz state
  const [quizPool, setQuizPool] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState({}); // questionId -> selectedOptionIdx (display order)
  const [confirmedAnswers, setConfirmedAnswers] = useState({}); // questionId -> boolean (whether choice locked in practice mode)
  const [quizStartTime, setQuizStartTime] = useState(null);
  const [quizTimeElapsed, setQuizTimeElapsed] = useState(0); // in seconds
  const [quizTimeLeft, setQuizTimeLeft] = useState(0); // in seconds (for exam mode)
  const [quizTimerActive, setQuizTimerActive] = useState(false);

  // Stats / History (Persisted in localStorage)
  const [history, setHistory] = useState(() => {
    const saved = localStorage.getItem('sap_quiz_history');
    return saved ? JSON.parse(saved) : { completed: 0, totalScore: 0, wrongQuestions: [] };
  });

  // Search query for Study Mode
  const [studySearch, setStudySearch] = useState('');

  // Confetti triggering
  const [showConfetti, setShowConfetti] = useState(false);

  // Track page timer interval
  const timerRef = useRef(null);

  // Sync theme with HTML attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Persist history
  useEffect(() => {
    localStorage.setItem('sap_quiz_history', JSON.stringify(history));
  }, [history]);

  // Handle quiz timer
  useEffect(() => {
    if (quizTimerActive) {
      timerRef.current = setInterval(() => {
        if (quizMode === 'exam') {
          setQuizTimeLeft((prev) => {
            if (prev <= 1) {
              clearInterval(timerRef.current);
              handleExamSubmit(true); // Auto-submit when time runs out
              return 0;
            }
            return prev - 1;
          });
        }
        setQuizTimeElapsed((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [quizTimerActive, quizMode]);

  // Helper: toggle theme
  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Start the quiz
  const startQuiz = (customPool = null) => {
    let pool = [];

    if (customPool) {
      pool = customPool;
    } else {
      pool = [...questions];

      // Filter for wrong answers only if toggled
      if (practiceIncorrectOnly && history.wrongQuestions.length > 0) {
        pool = pool.filter((q) => history.wrongQuestions.includes(q.id));
      }
    }

    if (pool.length === 0) {
      alert("No questions found matching the selected criteria.");
      return;
    }

    // Randomize questions if checked
    if (randomizeQuestions) {
      pool = shuffleArray(pool);
    }

    // Prepare questions (smart choice shuffling)
    const preparedPool = pool.map((q) => prepareQuestion(q, randomizeChoices));

    setQuizPool(preparedPool);
    setCurrentIndex(0);
    setSelectedAnswers({});
    setConfirmedAnswers({});
    setQuizStartTime(Date.now());
    setQuizTimeElapsed(0);

    if (quizMode === 'exam') {
      // 45 seconds per question in exam mode
      setQuizTimeLeft(preparedPool.length * 45);
    } else {
      setQuizTimeLeft(0);
    }

    setQuizTimerActive(true);
    setCurrentView('quiz');
    setShowConfetti(false);
  };

  // Option select handler
  const handleSelectOption = (displayIdx) => {
    const q = quizPool[currentIndex];

    // In practice mode, lock choices once answered/confirmed
    if (quizMode === 'practice' && confirmedAnswers[q.id]) {
      return;
    }

    setSelectedAnswers((prev) => ({
      ...prev,
      [q.id]: displayIdx
    }));

    if (quizMode === 'practice') {
      // Instantly confirm answer in practice mode
      setConfirmedAnswers((prev) => ({
        ...prev,
        [q.id]: true
      }));
    }
  };

  // Submit Exam Mode answers
  const handleExamSubmit = (isTimeOut = false) => {
    setQuizTimerActive(false);
    if (isTimeOut) {
      alert("Time is up! Your exam has been automatically submitted.");
    }
    
    // Evaluate answers
    let correctCount = 0;

    quizPool.forEach((q) => {
      const selectedDisplayIdx = selectedAnswers[q.id];
      const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
      const isCorrect = selectedDisplayOption && selectedDisplayOption.originalIdx === q.correctAnswer;
      if (isCorrect) {
        correctCount++;
      }
    });

    // Update history
    const scorePct = Math.round((correctCount / quizPool.length) * 100);
    
    // Union of historic wrong questions + new ones - newly correct ones
    const newWrongQuestions = [...history.wrongQuestions];
    quizPool.forEach((q) => {
      const selectedDisplayIdx = selectedAnswers[q.id];
      const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
      const isCorrect = selectedDisplayOption && selectedDisplayOption.originalIdx === q.correctAnswer;

      if (isCorrect) {
        const idx = newWrongQuestions.indexOf(q.id);
        if (idx > -1) newWrongQuestions.splice(idx, 1);
      } else {
        if (!newWrongQuestions.includes(q.id)) {
          newWrongQuestions.push(q.id);
        }
      }
    });

    setHistory((prev) => ({
      completed: prev.completed + 1,
      totalScore: prev.totalScore + scorePct,
      wrongQuestions: newWrongQuestions
    }));

    if (scorePct >= 75) {
      setShowConfetti(true);
    }
    setCurrentView('results');
  };

  // Practice mode next question
  const handlePracticeNext = () => {
    if (currentIndex < quizPool.length - 1) {
      setCurrentIndex((prev) => prev + 1);
    } else {
      setQuizTimerActive(false);
      
      let correctCount = 0;
      quizPool.forEach((q) => {
        const selectedDisplayIdx = selectedAnswers[q.id];
        const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
        const isCorrect = selectedDisplayOption && selectedDisplayOption.originalIdx === q.correctAnswer;
        if (isCorrect) correctCount++;
      });

      const scorePct = Math.round((correctCount / quizPool.length) * 100);

      const newWrongQuestions = [...history.wrongQuestions];
      quizPool.forEach((q) => {
        const selectedDisplayIdx = selectedAnswers[q.id];
        const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
        const isCorrect = selectedDisplayOption && selectedDisplayOption.originalIdx === q.correctAnswer;

        if (isCorrect) {
          const idx = newWrongQuestions.indexOf(q.id);
          if (idx > -1) newWrongQuestions.splice(idx, 1);
        } else {
          if (!newWrongQuestions.includes(q.id)) newWrongQuestions.push(q.id);
        }
      });

      setHistory((prev) => ({
        completed: prev.completed + 1,
        totalScore: prev.totalScore + scorePct,
        wrongQuestions: newWrongQuestions
      }));

      if (scorePct >= 75) {
        setShowConfetti(true);
      }
      setCurrentView('results');
    }
  };

  // Back to Dashboard with confirmation
  const handleQuitQuiz = () => {
    if (window.confirm("Are you sure you want to quit the current quiz? Your progress will not be saved.")) {
      setQuizTimerActive(false);
      setCurrentView('dashboard');
    }
  };

  // Helper to format time (MM:SS)
  const formatTime = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Calculate session stats for Results view
  const getSessionStats = () => {
    let correctCount = 0;
    let unansweredCount = 0;
    
    quizPool.forEach((q) => {
      const selectedDisplayIdx = selectedAnswers[q.id];
      if (selectedDisplayIdx === undefined) {
        unansweredCount++;
      } else if (q.displayOptions[selectedDisplayIdx].originalIdx === q.correctAnswer) {
        correctCount++;
      }
    });

    const totalCount = quizPool.length;
    const incorrectCount = totalCount - correctCount - unansweredCount;
    const pct = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

    return {
      correctCount,
      incorrectCount,
      unansweredCount,
      totalCount,
      pct,
      timeString: formatTime(quizTimeElapsed)
    };
  };

  const sessionStats = getSessionStats();

  // Retry only the wrong questions from the current quiz session
  const handleRetryIncorrect = () => {
    const wrongInSession = quizPool.filter((q) => {
      const selectedDisplayIdx = selectedAnswers[q.id];
      const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
      return !selectedDisplayOption || selectedDisplayOption.originalIdx !== q.correctAnswer;
    });

    const resetWrong = wrongInSession.map((q) => {
      const original = questions.find((o) => o.id === q.id);
      return prepareQuestion(original, randomizeChoices);
    });

    startQuiz(resetWrong);
  };

  // Share/Copy summary text
  const handleShareResult = () => {
    const modeName = quizMode === 'practice' ? 'Practice Mode' : 'Exam Mode';
    const text = `🏆 SAP AC010 Quiz Result!
Mode: ${modeName}
Score: ${sessionStats.correctCount}/${sessionStats.totalCount} (${sessionStats.pct}%)
Time Taken: ${sessionStats.timeString}
Try it out and practice for your exam!`;

    navigator.clipboard.writeText(text)
      .then(() => alert("Results summary copied to clipboard!"))
      .catch(() => alert("Failed to copy results. Please copy manually."));
  };

  // Filter study guide questions
  const filteredStudyQuestions = questions.filter((q) => {
    const matchesSearch = q.question.toLowerCase().includes(studySearch.toLowerCase()) || 
      q.options.some((opt) => opt.toLowerCase().includes(studySearch.toLowerCase())) ||
      (q.explanation && q.explanation.toLowerCase().includes(studySearch.toLowerCase()));
    return matchesSearch;
  });

  return (
    <div className="app-container">
      <ConfettiCanvas active={showConfetti} />

      {/* Navigation Header */}
      <nav className="navbar">
        <div className="brand" onClick={() => { setQuizTimerActive(false); setCurrentView('dashboard'); }}>
          <span className="brand-icon">⚡</span> SAP AC010 Quiz
        </div>
        <div className="nav-actions">
          {currentView !== 'dashboard' && (
            <button className="btn btn-secondary" style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }} onClick={() => setCurrentView('dashboard')}>
              Dashboard
            </button>
          )}
          <button className="btn-icon" onClick={toggleTheme} title="Toggle Light/Dark Theme">
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </div>
      </nav>

      {/* VIEW: DASHBOARD */}
      {currentView === 'dashboard' && (
        <div className="animate-fade-in">
          <h1 className="dashboard-title">Practice SAP AC010 Exam</h1>
          <p className="dashboard-subtitle">Interactive practice helper containing 64 verified unique questions.</p>

          {/* Stats Summary Banner */}
          <div className="stats-banner">
            <div className="stat-item">
              <div className="stat-val">{history.completed}</div>
              <div className="stat-label">Quizzes Completed</div>
            </div>
            <div className="stat-item">
              <div className="stat-val">
                {history.completed > 0 ? `${Math.round(history.totalScore / history.completed)}%` : '-'}
              </div>
              <div className="stat-label">Average Score</div>
            </div>
            <div className="stat-item">
              <div className="stat-val" style={{ color: history.wrongQuestions.length > 0 ? 'var(--error)' : 'var(--success)' }}>
                {history.wrongQuestions.length}
              </div>
              <div className="stat-label">Wrong Questions Bank</div>
            </div>
          </div>

          <div className="grid-2">
            {/* Panel 1: Quiz Configuration */}
            <div className="glass-card">
              <h2 className="section-title"><span>🛠️</span> Quiz Settings</h2>

              {/* Mode Select */}
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem' }}>
                <button 
                  className={`btn ${quizMode === 'practice' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, padding: '0.6rem 0.75rem', fontSize: '0.9rem' }}
                  onClick={() => { setQuizMode('practice'); setPracticeIncorrectOnly(false); }}
                >
                  📖 Practice Mode
                </button>
                <button 
                  className={`btn ${quizMode === 'exam' ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ flex: 1, padding: '0.6rem 0.75rem', fontSize: '0.9rem' }}
                  onClick={() => { setQuizMode('exam'); setPracticeIncorrectOnly(false); }}
                >
                  ⏱️ Exam Mode
                </button>
              </div>

              {/* Setting Switches */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div className="toggle-row">
                  <div className="toggle-info">
                    <span className="toggle-label">Randomize Question Order</span>
                    <span className="toggle-desc">Shuffles the question list</span>
                  </div>
                  <label className="switch">
                    <input 
                      type="checkbox" 
                      checked={randomizeQuestions} 
                      onChange={(e) => setRandomizeQuestions(e.target.checked)} 
                    />
                    <span className="slider"></span>
                  </label>
                </div>

                <div className="toggle-row">
                  <div className="toggle-info">
                    <span className="toggle-label">Randomize Choices (A/B/C/D)</span>
                    <span className="toggle-desc">Shuffles option order safely</span>
                  </div>
                  <label className="switch">
                    <input 
                      type="checkbox" 
                      checked={randomizeChoices} 
                      onChange={(e) => setRandomizeChoices(e.target.checked)} 
                    />
                    <span className="slider"></span>
                  </label>
                </div>

                {history.wrongQuestions.length > 0 && (
                  <div className="toggle-row">
                    <div className="toggle-info">
                      <span className="toggle-label" style={{ color: 'var(--error)' }}>Wrong Questions Only</span>
                      <span className="toggle-desc">Practice only previously failed items</span>
                    </div>
                    <label className="switch">
                      <input 
                        type="checkbox" 
                        checked={practiceIncorrectOnly} 
                        onChange={(e) => setPracticeIncorrectOnly(e.target.checked)} 
                      />
                      <span className="slider"></span>
                    </label>
                  </div>
                )}
              </div>

              <button 
                className="btn btn-primary" 
                style={{ width: '100%', marginTop: '1.5rem' }}
                onClick={() => startQuiz()}
              >
                🚀 Start Quiz ({practiceIncorrectOnly ? history.wrongQuestions.length : questions.length} Qs)
              </button>
            </div>

            {/* Panel 2: Study Guide & Utilities */}
            <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
              <div>
                <h2 className="section-title"><span>📚</span> Study Center</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', lineHeight: '1.5', marginBottom: '1.25rem' }}>
                  Browse all 64 unique exam questions at your own pace. The correct answers are highlighted in yellow, matching the PDF answer sheets.
                </p>
                <button className="btn btn-secondary" style={{ width: '100%' }} onClick={() => setCurrentView('study')}>
                  📖 Open Study Guide & Search
                </button>
              </div>

              <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--card-border)', paddingTop: '1rem' }}>
                <h3 style={{ fontSize: '0.9rem', marginBottom: '0.4rem' }}>💡 Study Tip:</h3>
                <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', lineHeight: '1.4' }}>
                  Practice mode gives you instant answers and visual explanations. Use Exam Mode when you feel ready to simulate real time limits.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: QUIZ ACTIVE */}
      {currentView === 'quiz' && (
        <div className="animate-fade-in">
          {/* Quiz Stats Bar */}
          <div className="quiz-header">
            <div>
              Question <span style={{ fontWeight: '700', color: 'var(--text-primary)' }}>{currentIndex + 1}</span> of {quizPool.length}
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
              <span className="quiz-badge">SAP AC010</span>
              <div className={`timer ${quizMode === 'exam' && quizTimeLeft < 60 ? 'timer-warning' : ''}`}>
                ⏱️ {quizMode === 'exam' ? formatTime(quizTimeLeft) : formatTime(quizTimeElapsed)}
              </div>
            </div>
          </div>

          <div className="quiz-progress-container">
            <div 
              className="quiz-progress-bar" 
              style={{ width: `${((currentIndex + (quizMode === 'practice' && confirmedAnswers[quizPool[currentIndex].id] ? 1 : 0)) / quizPool.length) * 100}%` }}
            />
          </div>

          {/* Question Card */}
          <div className="glass-card">
            <div className="question-text">
              {quizPool[currentIndex].question}
            </div>

            <div className="options-list">
              {quizPool[currentIndex].displayOptions.map((opt, idx) => {
                const qId = quizPool[currentIndex].id;
                const isSelected = selectedAnswers[qId] === idx;
                const isConfirmed = confirmedAnswers[qId];
                const originalCorrectIdx = quizPool[currentIndex].correctAnswer;
                
                let optionClass = '';
                if (isSelected) optionClass = 'selected';

                if (isConfirmed) {
                  const isThisCorrect = opt.originalIdx === originalCorrectIdx;
                  if (isThisCorrect) {
                    optionClass = 'correct';
                  } else if (isSelected) {
                    optionClass = 'incorrect';
                  }
                }

                const prefix = String.fromCharCode(97 + idx); // a, b, c, d...

                return (
                  <button 
                    key={idx}
                    className={`option-item ${optionClass}`}
                    onClick={() => handleSelectOption(idx)}
                    disabled={isConfirmed}
                  >
                    <span className="option-prefix">{prefix}.</span>
                    <span className="option-content">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {/* Explanation box (Practice mode only, after answering) */}
            {quizMode === 'practice' && confirmedAnswers[quizPool[currentIndex].id] && (
              <div className="explanation-box">
                <div className="explanation-title">📝 Explanation & Highlight</div>
                <div className="explanation-text">
                  The correct answer is <span className="highlight-yellow">{
                    quizPool[currentIndex].options[quizPool[currentIndex].correctAnswer]
                  }</span>.
                  {quizPool[currentIndex].explanation && (
                    <p style={{ marginTop: '0.5rem' }}>{quizPool[currentIndex].explanation}</p>
                  )}
                </div>
              </div>
            )}

            {/* Nav Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1.5rem', borderTop: '1px solid var(--card-border)', paddingTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={handleQuitQuiz}>
                🛑 Quit Quiz
              </button>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {quizMode === 'exam' && (
                  <>
                    <button 
                      className="btn btn-secondary"
                      disabled={currentIndex === 0}
                      onClick={() => setCurrentIndex((prev) => prev - 1)}
                    >
                      ⬅️ Prev
                    </button>
                    {currentIndex < quizPool.length - 1 ? (
                      <button 
                        className="btn btn-primary"
                        onClick={() => setCurrentIndex((prev) => prev + 1)}
                      >
                        Next ➡️
                      </button>
                    ) : (
                      <button 
                        className="btn btn-primary"
                        style={{ backgroundColor: 'var(--success)' }}
                        onClick={() => handleExamSubmit(false)}
                      >
                        📥 Submit Exam
                      </button>
                    )}
                  </>
                )}

                {quizMode === 'practice' && (
                  <button 
                    className="btn btn-primary"
                    disabled={!confirmedAnswers[quizPool[currentIndex].id]}
                    onClick={handlePracticeNext}
                  >
                    {currentIndex < quizPool.length - 1 ? 'Next Question ➡️' : 'View Results 🏆'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: RESULTS */}
      {currentView === 'results' && (
        <div className="animate-fade-in">
          <div className="glass-card" style={{ padding: '2rem' }}>
            <div className="results-header">
              {/* Score Circular Progress (Flat style) */}
              <div className="results-score-circle">
                <div className="score-text">{sessionStats.correctCount} / {sessionStats.totalCount}</div>
                <div className="score-pct">{sessionStats.pct}% Correct</div>
              </div>

              <h2 className="results-verdict">
                {sessionStats.pct >= 85 ? '🌟 Excellent Job!' : sessionStats.pct >= 75 ? '👍 Passed!' : '📚 Keep Studying!'}
              </h2>
              <p className="results-summary-text">
                You completed the quiz in {sessionStats.timeString}.
              </p>
            </div>

            {/* Action buttons */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', justifyContent: 'center' }}>
              <button className="btn btn-primary" onClick={() => startQuiz()}>
                🔄 Retry Quiz
              </button>
              {sessionStats.incorrectCount > 0 && (
                <button className="btn btn-secondary" onClick={handleRetryIncorrect}>
                  🔁 Retry Incorrect ({sessionStats.incorrectCount})
                </button>
              )}
              <button className="btn btn-secondary" onClick={handleShareResult}>
                📋 Share Results
              </button>
              <button className="btn btn-secondary" onClick={() => setCurrentView('dashboard')}>
                🏠 Back to Dashboard
              </button>
            </div>

            {/* Detailed Question Review */}
            <div className="review-section">
              <h3 style={{ fontSize: '1.1rem', borderBottom: '1px solid var(--card-border)', paddingBottom: '0.5rem' }}>Question Review</h3>
              
              <div className="review-list">
                {quizPool.map((q, idx) => {
                  const selectedDisplayIdx = selectedAnswers[q.id];
                  const selectedDisplayOption = selectedDisplayIdx !== undefined ? q.displayOptions[selectedDisplayIdx] : null;
                  const isCorrect = selectedDisplayOption && selectedDisplayOption.originalIdx === q.correctAnswer;
                  
                  return (
                    <div key={q.id} className="review-item">
                      <div className="review-question-header">
                        <div className="review-question-title">
                          {idx + 1}. {q.question}
                        </div>
                        <span className={`review-badge ${isCorrect ? 'correct' : 'incorrect'}`}>
                          {isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>

                      <div className="review-answers">
                        {/* User Answer */}
                        <div className={`review-answer-line ${isCorrect ? 'correct-answer' : 'user-answer'}`}>
                          <strong>Your Answer:</strong> {selectedDisplayOption ? selectedDisplayOption.text : 'Unanswered'}
                        </div>

                        {/* Correct Answer if they got it wrong */}
                        {!isCorrect && (
                          <div className="review-answer-line correct-answer">
                            <strong>Correct Answer:</strong> {q.options[q.correctAnswer]}
                          </div>
                        )}

                        {/* Explanation */}
                        {q.explanation && (
                          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.4rem', borderLeft: '2px solid var(--primary)', paddingLeft: '0.5rem' }}>
                            {q.explanation}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW: STUDY GUIDE */}
      {currentView === 'study' && (
        <div className="animate-fade-in">
          <div className="glass-card" style={{ marginBottom: '1.25rem', padding: '1.5rem' }}>
            <h1 style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>📚 Study Guide Bank</h1>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '1rem' }}>
              Study all 64 unique exam questions at your own pace. Key answers are highlighted in yellow.
            </p>

            {/* Filter controls */}
            <div className="search-box">
              <span className="search-icon">🔍</span>
              <input 
                type="text" 
                className="search-input"
                style={{ margin: 0 }}
                placeholder="Search questions or keywords..."
                value={studySearch}
                onChange={(e) => setStudySearch(e.target.value)}
              />
            </div>
          </div>

          {/* List of questions */}
          <div>
            {filteredStudyQuestions.length > 0 ? (
              filteredStudyQuestions.map((q, idx) => (
                <div key={q.id} className="study-item glass-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                    <span className="quiz-badge" style={{ alignSelf: 'flex-start' }}>Question {q.number}</span>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>ID: {q.id}</span>
                  </div>
                  <h3 className="study-question-title">{q.question}</h3>
                  
                  <div className="study-options-list">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = optIdx === q.correctAnswer;
                      const prefix = String.fromCharCode(97 + optIdx); // a, b, c, d...

                      return (
                        <div key={optIdx} className={`study-option ${isCorrect ? 'highlighted-answer' : ''}`}>
                          <span className="option-prefix" style={{ fontWeight: '700', marginRight: '0.5rem' }}>{prefix}.</span>
                          <span>{opt}</span>
                        </div>
                      );
                    })}
                  </div>

                  {q.explanation && (
                    <div style={{ marginTop: '0.75rem', borderTop: '1px solid var(--card-border)', paddingTop: '0.5rem', fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      <strong>Concept Explanation:</strong> {q.explanation}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="glass-card" style={{ textAlign: 'center', padding: '2rem' }}>
                <p style={{ color: 'var(--text-secondary)' }}>No questions match your search.</p>
                <button className="btn btn-secondary" style={{ margin: '0.75rem auto 0' }} onClick={() => setStudySearch('')}>
                  Clear Search
                </button>
              </div>
            )}
          </div>

          <button 
            className="btn btn-primary" 
            style={{ width: '100%', marginTop: '1rem', marginBottom: '3rem' }}
            onClick={() => setCurrentView('dashboard')}
          >
            🏠 Back to Dashboard
          </button>
        </div>
      )}
    </div>
  );
}
