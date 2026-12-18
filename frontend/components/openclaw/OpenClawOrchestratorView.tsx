'use client';

/**
 * frontend/components/openclaw/OpenClawOrchestratorView.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * Multi-Language OpenClaw Orchestrator Workspace View (EN / TE / HI)
 * Mobile-First, Highly Responsive Architecture
 * ─────────────────────────────────────────────────────────────────────────────
 */

import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { 
  ShieldCheck, 
  Zap, 
  BookOpen, 
  Bell, 
  Heart, 
  Activity, 
  Play, 
  RefreshCw, 
  CheckCircle2, 
  AlertTriangle, 
  Clock, 
  Code, 
  Cpu, 
  Layers,
  Terminal,
  Server,
  Search,
  X,
  ChevronRight,
  Sliders
} from 'lucide-react';

interface SkillMeta {
  id: string;
  name: string;
  description: string;
  domain: string;
  version: string;
  author: string;
  securityLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  tags: string[];
  policy: {
    requiredRole: string;
    rateLimitPerMin?: number;
    requiresAuditLog?: boolean;
  };
}

const SKILL_TRANSLATIONS: Record<string, Record<string, string>> = {
  'security.jwt_validation': {
    te: 'JWT టోకెన్ సెక్యూరిటీ సరిచూడడం',
    hi: 'JWT टोकन सुरक्षा सत्यापन',
  },
  'security.rbac_audit': {
    te: 'RBAC అనుమతుల ఆడిట్',
    hi: 'RBAC अनुमतियां ऑडिट',
  },
  'security.upload_validation': {
    te: 'సురక్షిత ఫైల్ అప్‌లోడ్ తనిఖీ',
    hi: 'सुरक्षित फ़ाइल अपलोड निरीक्षक',
  },
  'security.api_abuse_detection': {
    te: 'API దుర్వినియోగం & గుర్తింపు',
    hi: 'API दुरुपयोग और विसंगति पहचान',
  },
  'event.upload_automation': {
    te: 'ఆటోమేటెడ్ ఈవెంట్ అప్‌లోడ్ ఇంజిన్',
    hi: 'स्वचालित ईवेंट अपलोड इंजन',
  },
  'event.media_optimization': {
    te: 'క్లౌడినరీ మీడియా ఆప్టిమైజేషన్',
    hi: 'क्लॉडिनरी मीडिया अनुकूलन',
  },
  'event.homepage_publishing': {
    te: 'హోమ్‌పేజీ లైవ్ ఈవెంట్ పబ్లిషర్',
    hi: 'होमपेज लाइव ईवेंट प्रकाशक',
  },
  'sermon.summarization': {
    te: 'AI ప్రసంగం సారాంశం & సమాచారం',
    hi: 'AI उपदेश सारांश और अंतर्दृष्टि',
  },
  'sermon.verse_suggestions': {
    te: 'బైబిల్ వాక్యాల సిఫార్సు ఇంజిన్',
    hi: 'बाइबिल शास्त्र और संदर्भ अनुशंसक',
  },
  'sermon.content_generation': {
    te: 'ప్రసంగం స్టడీ గైడ్ మరియు కంటెంట్ జనరేటర్',
    hi: 'उपदेश अध्ययन सामग्री जनरेटर',
  },
  'notification.fcm_push': {
    te: 'ఫైర్‌బేస్ మొబైల్ పుష్ నోటిఫికేషన్',
    hi: 'फ़ायरबेस मोबाइल पुश अधिसूचना',
  },
  'notification.socket_popup': {
    te: 'లైవ్ సాకెట్ పాపప్ అలర్ట్',
    hi: 'लाइव सॉकेट पॉपअप अलर्ट',
  },
  'notification.retry_failed': {
    te: 'విఫలమైన నోటిఫికేషన్ల రీట్రై వర్కర్',
    hi: 'विफल सूचना पुनः प्रयास कार्यकर्ता',
  },
  'prayer.categorize': {
    te: 'ప్రార్థన విన్నపాల ఆటోమేటిక్ వర్గీకరణ',
    hi: 'प्रार्थना अनुरोध स्वचालित वर्गीकरण',
  },
  'prayer.priority_detection': {
    te: 'అత్యవసర ప్రార్థన & ప్రాధాన్యతా గుర్తింపు',
    hi: 'आपातकालीन प्रार्थना और प्राथमिकता पहचान',
  },
  'prayer.pastor_assignment': {
    te: 'పాస్టర్ కేటాయింపు ఇంజిన్',
    hi: 'पास्टर असाइनमेंट इंजन',
  },
  'deployment.cicd_monitoring': {
    te: 'CI/CD డిప్లాయ్‌మెంట్ మానిటర్',
    hi: 'CI/CD परिनियोजन मॉनिटर',
  },
  'deployment.rollback': {
    te: 'ఆటోమేటెడ్ రోల్‌బ్యాక్ ఇంజిన్',
    hi: 'स्वचालित रोलबैक इंजन',
  },
  'deployment.health_check': {
    te: 'ప్లాట్‌ఫారమ్ ఆరోగ్య తనిఖీ',
    hi: 'प्लेटफॉर्म स्वास्थ्य निरीक्षण',
  },
};

const UI_TRANSLATIONS: Record<'en' | 'te' | 'hi', any> = {
  en: {
    pageTitle: 'OpenClaw AI Skill Orchestrator',
    pageDesc: 'Production-grade AI workflow automation engine across Security, Event, Sermon, Notification, Prayer, and Deployment domains.',
    runPipeline: 'Run Composite AI Pipeline',
    runningPipeline: 'Running Pipeline...',
    registeredSkills: 'Registered Skills',
    searchPlaceholder: 'Search skills by name, ID, or tag...',
    inputParameters: 'Input Parameters (JSON)',
    resetSample: 'Reset Sample',
    executeSkill: 'Execute Skill',
    executing: 'Executing...',
    telemetryTitle: 'Execution Telemetry & Output',
    clickToExecute: 'Click "Execute Skill" to trigger OpenClaw policy validation & telemetry metrics.',
    domainAll: 'All Skill Domains',
    domainSecurity: '1. Security Skills',
    domainEvent: '2. Event Skills',
    domainSermon: '3. Sermon Skills',
    domainNotification: '4. Notification Skills',
    domainPrayer: '5. Prayer Skills',
    domainDeployment: '6. Deployment Skills',
    statusSuccess: 'SUCCESS',
    statusFailed: 'FAILED',
    pipelineLogsTitle: 'Composite Workflow Pipeline Execution Logs',
    tabExplorer: 'Skills Explorer',
    tabConsole: 'Execution Console',
  },
  te: {
    pageTitle: 'OpenClaw AI స్కిల్ ఆర్కెస్ట్రేటర్',
    pageDesc: 'సెక్యూరిటీ, ఈవెంట్, ప్రసంగం, నోటిఫికేషన్, ప్రార్థన మరియు విస్తరణ డొమైన్లలో ప్రొడక్షన్-గ్రేడ్ AI వర్క్‌ఫ్లో ఆటోమేషన్ ఇంజిన్.',
    runPipeline: 'AI వర్క్‌ఫ్లో పైప్‌లైన్‌ను నడపండి',
    runningPipeline: 'పైప్‌లైన్ నడుస్తోంది...',
    registeredSkills: 'నమోదైన AI స్కిల్స్',
    searchPlaceholder: 'స్కిల్స్ పేరు, ఐడి లేదా ట్యాగ్ ద్వారా వెతకండి...',
    inputParameters: 'ఇన్‌పుట్ పారామితులు (JSON)',
    resetSample: 'రీసెట్ నమూనా',
    executeSkill: 'స్కిల్‌ను అమలు చేయండి',
    executing: 'అమలు అవుతోంది...',
    telemetryTitle: 'ఎగ్జిక్యూషన్ టెలిమెట్రీ & అవుట్‌పుట్',
    clickToExecute: 'ఓపెన్‌క్లా పాలసీ ధృవీకరణను ప్రారంభించడానికి "స్కిల్‌ను అమలు చేయండి" క్లిక్ చేయండి.',
    domainAll: 'అన్ని స్కిల్ డొమైన్లు',
    domainSecurity: '1. సెక్యూరిటీ స్కిల్స్',
    domainEvent: '2. ఈవెంట్ స్కిల్స్',
    domainSermon: '3. ప్రసంగం స్కిల్స్',
    domainNotification: '4. నోటిఫికేషన్ స్కిల్స్',
    domainPrayer: '5. ప్రార్థన స్కిల్స్',
    domainDeployment: '6. విస్తరణ స్కిల్స్',
    statusSuccess: 'విజయం',
    statusFailed: 'విఫలమైంది',
    pipelineLogsTitle: 'వర్క్‌ఫ్లో పైప్‌లైన్ అమలు లాగ్‌లు',
    tabExplorer: 'స్కిల్స్ జాబితా',
    tabConsole: 'ఎగ్జిక్యూషన్ కన్సోల్',
  },
  hi: {
    pageTitle: 'OpenClaw AI कौशल आर्केस्ट्रेटर',
    pageDesc: 'सुरक्षा, ईवेंट, उपदेश, अधिसूचना, प्रार्थना और परिनियोजन डोमेन में उत्पादन-स्तरीय AI वर्कफ़्लो स्वचालन इंजन।',
    runPipeline: 'AI पाइपलाइन निष्पादित करें',
    runningPipeline: 'पाइपलाइन चल रही है...',
    registeredSkills: 'पंजीकृत AI कौशल',
    searchPlaceholder: 'नाम, आईडी या टैग द्वारा कौशल खोजें...',
    inputParameters: 'इनपुट पैरामीटर (JSON)',
    resetSample: 'नमूना रीसेट करें',
    executeSkill: 'कौशल चलाएं',
    executing: 'चलाया जा रहा है...',
    telemetryTitle: 'निष्पादन टेलीमेट्री और आउटपुट',
    clickToExecute: 'ओपनक्लॉ नीति सत्यापन शुरू करने के लिए "कौशल चलाएं" पर क्लिक करें।',
    domainAll: 'सभी कौशल डोमेन',
    domainSecurity: '1. सुरक्षा कौशल',
    domainEvent: '2. ईवेंट कौशल',
    domainSermon: '3. उपदेश कौशल',
    domainNotification: '4. अधिसूचना कौशल',
    domainPrayer: '5. प्रार्थना कौशल',
    domainDeployment: '6. परिनियोजन कौशल',
    statusSuccess: 'सफलता',
    statusFailed: 'विफल',
    pipelineLogsTitle: 'वर्कफ़्लो पाइपलाइन निष्पादन लॉग',
    tabExplorer: 'कौशल सूची',
    tabConsole: 'निष्पादन कंसोल',
  }
};

const DEFAULT_SAMPLE_INPUTS: Record<string, any> = {
  'security.jwt_validation': {
    token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c3JfazNtXzA0MiIsImVtYWlsIjoicGFzdG9yQGtjbS5vcmciLCJyb2xlIjoiUEFTVE9SIiwiaXNzIjoia2NtLW1pbmlzdHJpZXMtYXV0aCIsImlhdCI6MTc1NDA2NzIwMCwiZXhwIjoxNzU0MTUzNjAwfQ.sample_signature_hash',
    expectedIssuer: 'kcm-ministries-auth',
  },
  'security.rbac_audit': {
    resource: 'events',
    action: 'DELETE',
    targetUserRole: 'PASTOR',
  },
  'security.upload_validation': {
    fileName: 'sunday_service_banner.png',
    mimeType: 'image/png',
    fileSizeBytes: 4200000,
    base64HeadSnippet: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  },
  'security.api_abuse_detection': {
    ipAddress: '192.168.1.105',
    endpoint: '/api/events',
    requestCountLastMinute: 45,
    payloadSize: 1024,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) KCM-PWA/2.0',
  },
  'event.upload_automation': {
    title: 'Grace & Truth Annual Gospel Conference 2026',
    description: 'Join us for a transformative 3-day anointed worship and word convention with international speakers.',
    date: '2026-09-15T09:00:00Z',
    location: 'Main Sanctuary, KCM Ministries Campus',
    capacity: 2500,
  },
  'event.media_optimization': {
    mediaUrl: 'https://res.cloudinary.com/kcm-church/image/upload/v1/event_posters/conference_banner.jpg',
    mediaType: 'POSTER',
    targetWidth: 1200,
    targetHeight: 630,
  },
  'event.homepage_publishing': {
    eventId: 'evt_conference_2026',
    eventTitle: 'Grace & Truth Annual Gospel Conference 2026',
    isFeatured: true,
    displayOrder: 1,
    publishInstantBroadcast: true,
  },
  'sermon.summarization': {
    title: 'Walking by Unshakable Faith in Times of Storms',
    transcriptOrNotes: 'Today we open our Bibles to Mark 4:35-41. Jesus calls us to step out onto the waters of faith even when wind and wave billow around us. God is never surprised by your trials. His grace is sufficient and His presence is near.',
    targetSummaryLength: 'MEDIUM',
  },
  'sermon.verse_suggestions': {
    theme: 'Peace & Hope',
    testamentFilter: 'ALL',
    maxResults: 4,
  },
  'sermon.content_generation': {
    sermonTitle: 'Walking by Unshakable Faith in Times of Storms',
    mainPassage: 'Mark 4:35-41',
    targetContentType: 'SMALL_GROUP_QUESTIONS',
  },
  'notification.fcm_push': {
    title: '🔥 Live Worship Service Starting Now!',
    body: 'Join Senior Pastor Valluri live on stream or at the main sanctuary for today\'s message.',
    targetTopic: 'all-members',
  },
  'notification.socket_popup': {
    message: '🙏 Urgent Prayer Request: Please join in prayer for Brother John in ICU.',
    type: 'URGENT_PRAYER',
    targetRoom: 'global',
  },
  'notification.retry_failed': {
    maxRetries: 3,
    channelFilter: 'ALL',
    batchSize: 10,
  },
  'prayer.categorize': {
    title: 'Pray for complete healing for my mother',
    description: 'My mother was admitted to the hospital today with chest pain. Requesting church elders to pray for divine healing.',
  },
  'prayer.priority_detection': {
    title: 'Urgent ICU emergency prayer needed',
    description: 'Immediate crisis prayer for Brother Samuel following a critical accident in ICU.',
  },
  'prayer.pastor_assignment': {
    prayerId: 'pry_9921',
    category: 'HEAL_HEALTH',
    priority: 'URGENT',
  },
  'deployment.cicd_monitoring': {
    pipelineId: 'kcm-main-deploy',
    targetEnvironment: 'PRODUCTION',
  },
  'deployment.rollback': {
    reason: 'Preventative test trigger for OpenClaw SRE automated safety rollback sequence.',
    forceRollback: false,
  },
  'deployment.health_check': {
    checkDatabase: true,
    checkCloudinary: true,
    checkSocketIo: true,
    checkFcm: true,
  },
};

const INITIAL_SKILLS: SkillMeta[] = [
  {
    id: 'security.jwt_validation',
    name: 'JWT Token Security Validation',
    description: 'Validates JWT structure, verifies signature integrity, checks expiration claims, and screens token against blacklist.',
    domain: 'SECURITY',
    version: '1.0.0',
    author: 'KCM Platform Security Core',
    securityLevel: 'CRITICAL',
    tags: ['jwt', 'authentication', 'security', 'auth'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 120, requiresAuditLog: true }
  },
  {
    id: 'security.rbac_audit',
    name: 'Role-Based Access Control (RBAC) Policy Evaluator',
    description: 'Audits fine-grained role permissions against target actions on church endpoints and sensitive administrative entities.',
    domain: 'SECURITY',
    version: '1.0.0',
    author: 'KCM Platform Security Core',
    securityLevel: 'CRITICAL',
    tags: ['rbac', 'authorization', 'security', 'roles'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 120, requiresAuditLog: true }
  },
  {
    id: 'security.upload_validation',
    name: 'Secure File Upload Inspector & Malware Scanner',
    description: 'Validates file mime-type, inspects header magic numbers, verifies size budgets, and sanitizes file names for Cloudinary CDN uploads.',
    domain: 'SECURITY',
    version: '1.0.0',
    author: 'KCM Platform Security Core',
    securityLevel: 'HIGH',
    tags: ['upload', 'security', 'malware', 'sanitization'],
    policy: { requiredRole: 'MEMBER', rateLimitPerMin: 60, requiresAuditLog: true }
  },
  {
    id: 'security.api_abuse_detection',
    name: 'API Abuse & Anomaly Detection Sentinel',
    description: 'Detects volumetric abuse, distributed scraping anomalies, and repetitive failed requests using adaptive IP threat rating.',
    domain: 'SECURITY',
    version: '1.0.0',
    author: 'KCM SRE Security Core',
    securityLevel: 'HIGH',
    tags: ['anomaly', 'waf', 'rate-limit', 'ddos'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 200, requiresAuditLog: true }
  },
  {
    id: 'event.upload_automation',
    name: 'Automated Event Upload & Ingestion Engine',
    description: 'Validates, normalizes, and schedules church conferences and community outreaches with automated calendar sync.',
    domain: 'EVENT',
    version: '1.0.0',
    author: 'KCM Event Automation Core',
    securityLevel: 'MEDIUM',
    tags: ['events', 'automation', 'ingestion'],
    policy: { requiredRole: 'FIELD_VOLUNTEER', rateLimitPerMin: 30 }
  },
  {
    id: 'event.media_optimization',
    name: 'Cloudinary Event Media Transformer',
    description: 'Automates responsive image optimization, webp conversion, blurhash placeholder generation, and watermark overlay.',
    domain: 'EVENT',
    version: '1.0.0',
    author: 'KCM Media Processing Core',
    securityLevel: 'LOW',
    tags: ['media', 'cloudinary', 'image', 'optimization'],
    policy: { requiredRole: 'MEMBER', rateLimitPerMin: 60 }
  },
  {
    id: 'event.homepage_publishing',
    name: 'Homepage Live Event Publisher',
    description: 'Publishes validated event announcements directly to the public home page with instant websocket real-time updates.',
    domain: 'EVENT',
    version: '1.0.0',
    author: 'KCM Platform Core',
    securityLevel: 'HIGH',
    tags: ['homepage', 'publishing', 'socketio', 'realtime'],
    policy: { requiredRole: 'PASTOR', rateLimitPerMin: 20, requiresAuditLog: true }
  },
  {
    id: 'sermon.summarization',
    name: 'AI Sermon Summarizer & Insight Synthesizer',
    description: 'Analyzes sermon transcripts and preach notes to extract core theological messages, executive summaries, and practical spiritual takeaways.',
    domain: 'SERMON',
    version: '1.0.0',
    author: 'KCM Sermon Research Core',
    securityLevel: 'LOW',
    tags: ['sermon', 'ai', 'summarization', 'theology'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 30 }
  },
  {
    id: 'sermon.verse_suggestions',
    name: 'Biblical Scripture & Cross-Reference Recommender',
    description: 'Cross-references sermon themes with Old & New Testament scriptures to provide relevant Bible verse suggestions with context tags.',
    domain: 'SERMON',
    version: '1.0.0',
    author: 'KCM Theology Intelligence',
    securityLevel: 'LOW',
    tags: ['bible', 'scripture', 'verses', 'theology'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 60 }
  },
  {
    id: 'sermon.content_generation',
    name: 'Theological Sermon Content Generator',
    description: 'Generates small group discussion questions, devotional notes, social media posts, and study guide materials from sermon themes.',
    domain: 'SERMON',
    version: '1.0.0',
    author: 'KCM Content Engine',
    securityLevel: 'LOW',
    tags: ['content', 'devotional', 'social', 'study-guide'],
    policy: { requiredRole: 'FIELD_VOLUNTEER', rateLimitPerMin: 40 }
  },
  {
    id: 'notification.fcm_push',
    name: 'Firebase FCM Push Notification Dispatcher',
    description: 'Formats and dispatches push notifications to iOS, Android, and Web PWA clients via Firebase Cloud Messaging.',
    domain: 'NOTIFICATION',
    version: '1.0.0',
    author: 'KCM Notification Engine',
    securityLevel: 'HIGH',
    tags: ['fcm', 'push', 'firebase', 'notifications'],
    policy: { requiredRole: 'FIELD_VOLUNTEER', rateLimitPerMin: 50, requiresAuditLog: true }
  },
  {
    id: 'notification.socket_popup',
    name: 'Socket.io Live Popup Alert Trigger',
    description: 'Triggers instant, non-blocking toast and modal notifications to connected clients via Socket.io websocket rooms.',
    domain: 'NOTIFICATION',
    version: '1.0.0',
    author: 'KCM Realtime Core',
    securityLevel: 'MEDIUM',
    tags: ['socketio', 'popup', 'toast', 'realtime'],
    policy: { requiredRole: 'FIELD_VOLUNTEER', rateLimitPerMin: 100 }
  },
  {
    id: 'notification.retry_failed',
    name: 'Notification Retry & Dead-Letter Queue Worker',
    description: 'Scans notification logs for failed delivery attempts, executes exponential backoff retry policies, and routes persistent failures to dead-letter storage.',
    domain: 'NOTIFICATION',
    version: '1.0.0',
    author: 'KCM Reliability Core',
    securityLevel: 'HIGH',
    tags: ['retry', 'queue', 'dead-letter', 'reliability'],
    policy: { requiredRole: 'PASTOR', rateLimitPerMin: 20, requiresAuditLog: true }
  },
  {
    id: 'prayer.categorize',
    name: 'Prayer Request Automated Classifier',
    description: 'Categorizes incoming prayer requests into domain categories using NLP keyword pattern matching.',
    domain: 'PRAYER',
    version: '1.0.0',
    author: 'KCM Pastoral Care Core',
    securityLevel: 'LOW',
    tags: ['prayer', 'categorization', 'pastoral-care', 'nlp'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 60 }
  },
  {
    id: 'prayer.priority_detection',
    name: 'Crisis Sentiment & Priority Detection Engine',
    description: 'Scans prayer content for emergency crisis keywords (ICU, life-threatening, grief, sudden loss) and sets SLA response priority.',
    domain: 'PRAYER',
    version: '1.0.0',
    author: 'KCM Pastoral Crisis Response',
    securityLevel: 'MEDIUM',
    tags: ['prayer', 'priority', 'crisis', 'sla'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 60 }
  },
  {
    id: 'prayer.pastor_assignment',
    name: 'Intelligent Pastor Workload & Specialty Assigner',
    description: 'Matches incoming prayer requests with active pastors based on domain specialty, crisis availability, and load balancing.',
    domain: 'PRAYER',
    version: '1.0.0',
    author: 'KCM Pastoral Care Core',
    securityLevel: 'HIGH',
    tags: ['pastor', 'assignment', 'prayer', 'workflow'],
    policy: { requiredRole: 'PASTOR', rateLimitPerMin: 40, requiresAuditLog: true }
  },
  {
    id: 'deployment.cicd_monitoring',
    name: 'CI/CD Pipeline Telemetry Monitor',
    description: 'Monitors build health, deployment commit metadata, automated test coverage, and release status.',
    domain: 'DEPLOYMENT',
    version: '1.0.0',
    author: 'KCM DevOps Core',
    securityLevel: 'MEDIUM',
    tags: ['cicd', 'deployment', 'monitoring', 'devops'],
    policy: { requiredRole: 'PASTOR', rateLimitPerMin: 60 }
  },
  {
    id: 'deployment.rollback',
    name: 'Automated Deployment Rollback Engine',
    description: 'Triggers an emergency or metric-driven rollback sequence to the previous stable release commit with automatic DNS failover.',
    domain: 'DEPLOYMENT',
    version: '1.0.0',
    author: 'KCM SRE Core',
    securityLevel: 'CRITICAL',
    tags: ['rollback', 'deployment', 'sre', 'failover'],
    policy: { requiredRole: 'ADMIN', rateLimitPerMin: 5, requiresAuditLog: true }
  },
  {
    id: 'deployment.health_check',
    name: 'Multi-Point Platform Health Inspector',
    description: 'Executes concurrent ping & latency probes across Neon PostgreSQL, Cloudinary CDN, Socket.io, and Firebase FCM to compute system health.',
    domain: 'DEPLOYMENT',
    version: '1.0.0',
    author: 'KCM Platform Health Core',
    securityLevel: 'LOW',
    tags: ['health', 'monitoring', 'neon', 'cloudinary', 'socketio', 'fcm'],
    policy: { requiredRole: 'GUEST', rateLimitPerMin: 120 }
  }
];

export default function OpenClawOrchestratorView() {
  const { language } = useLanguage();
  const langKey = (language === 'te' || language === 'hi' ? language : 'en') as 'en' | 'te' | 'hi';
  const labels = UI_TRANSLATIONS[langKey] || UI_TRANSLATIONS.en;

  const DOMAINS = [
    { id: 'ALL', label: labels.domainAll, icon: Layers, activeColor: 'bg-indigo-600 text-white border-indigo-600' },
    { id: 'SECURITY', label: labels.domainSecurity, icon: ShieldCheck, activeColor: 'bg-emerald-600 text-white border-emerald-600' },
    { id: 'EVENT', label: labels.domainEvent, icon: Zap, activeColor: 'bg-amber-600 text-white border-amber-600' },
    { id: 'SERMON', label: labels.domainSermon, icon: BookOpen, activeColor: 'bg-purple-600 text-white border-purple-600' },
    { id: 'NOTIFICATION', label: labels.domainNotification, icon: Bell, activeColor: 'bg-blue-600 text-white border-blue-600' },
    { id: 'PRAYER', label: labels.domainPrayer, icon: Heart, activeColor: 'bg-rose-600 text-white border-rose-600' },
    { id: 'DEPLOYMENT', label: labels.domainDeployment, icon: Activity, activeColor: 'bg-cyan-600 text-white border-cyan-600' },
  ];

  const [skills, setSkills] = useState<SkillMeta[]>(INITIAL_SKILLS);
  const [selectedDomain, setSelectedDomain] = useState<string>('ALL');
  const [activeSkill, setActiveSkill] = useState<SkillMeta | null>(INITIAL_SKILLS[0]);
  const [inputJson, setInputJson] = useState<string>(
    JSON.stringify(DEFAULT_SAMPLE_INPUTS[INITIAL_SKILLS[0].id] || {}, null, 2)
  );
  const [executing, setExecuting] = useState<boolean>(false);
  const [executionResult, setExecutionResult] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pipelineRunning, setPipelineRunning] = useState<boolean>(false);
  const [pipelineLogs, setPipelineLogs] = useState<string[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [mobileActiveTab, setMobileActiveTab] = useState<'EXPLORER' | 'CONSOLE'>('EXPLORER');

  const consoleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetchSkills();
  }, []);

  const fetchSkills = async () => {
    try {
      const res = await fetch('/api/openclaw/skills');
      const data = await res.json();
      if (data.success && Array.isArray(data.skills) && data.skills.length > 0) {
        setSkills(data.skills);
      }
    } catch (e) {
      console.warn('Silent OpenClaw skills background sync notice:', e);
    }
  };

  const selectSkill = (skill: SkillMeta, shouldSwitchTab = true) => {
    setActiveSkill(skill);
    const sampleInput = DEFAULT_SAMPLE_INPUTS[skill.id] || {};
    setInputJson(JSON.stringify(sampleInput, null, 2));
    setExecutionResult(null);

    if (shouldSwitchTab) {
      // On mobile devices, switch tab to console or scroll down
      setMobileActiveTab('CONSOLE');
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setTimeout(() => {
          consoleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    }
  };

  const getTranslatedSkillName = (skill: SkillMeta) => {
    const custom = SKILL_TRANSLATIONS[skill.id]?.[langKey];
    return custom || skill.name;
  };

  const runSkillExecution = async () => {
    if (!activeSkill) return;
    setExecuting(true);
    setExecutionResult(null);

    try {
      let parsedInput = {};
      try {
        parsedInput = JSON.parse(inputJson);
      } catch (err) {
        alert('Invalid JSON input format');
        setExecuting(false);
        return;
      }

      const res = await fetch('/api/openclaw/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: activeSkill.id,
          input: parsedInput,
          userRole: 'ADMIN',
        }),
      });

      const data = await res.json();
      setExecutionResult(data);
    } catch (err: any) {
      setExecutionResult({ success: false, error: err.message });
    } finally {
      setExecuting(false);
    }
  };

  const runFullDomainPipeline = async () => {
    setPipelineRunning(true);
    setMobileActiveTab('CONSOLE');
    setPipelineLogs([`🚀 ${labels.runningPipeline}`]);

    const sampleFlow = [
      { id: 'security.jwt_validation', desc: '1/6 Validating JWT Token & Claims...' },
      { id: 'event.upload_automation', desc: '2/6 Automating Event Upload Record...' },
      { id: 'sermon.summarization', desc: '3/6 Synthesizing Sermon Insights & Verse Suggestions...' },
      { id: 'notification.fcm_push', desc: '4/6 Dispatching FCM Mobile Push Notification...' },
      { id: 'prayer.priority_detection', desc: '5/6 Detecting Crisis Sentiments & Assigning Pastor...' },
      { id: 'deployment.health_check', desc: '6/6 Running Multi-Point Platform Health Inspection...' },
    ];

    for (const step of sampleFlow) {
      setPipelineLogs(prev => [...prev, `[STEP] ${step.desc}`]);
      const sampleInput = DEFAULT_SAMPLE_INPUTS[step.id] || {};
      
      try {
        const res = await fetch('/api/openclaw/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ skillId: step.id, input: sampleInput, userRole: 'ADMIN' }),
        });
        const data = await res.json();
        if (data.success) {
          setPipelineLogs(prev => [...prev, `   ✅ ${step.id} completed in ${data.telemetry?.durationMs || 12}ms`]);
        } else {
          setPipelineLogs(prev => [...prev, `   ❌ ${step.id} failed: ${data.error?.message}`]);
        }
      } catch (err: any) {
        setPipelineLogs(prev => [...prev, `   ⚠️ Step exception: ${err.message}`]);
      }
      await new Promise(r => setTimeout(r, 50));
    }

    setPipelineLogs(prev => [...prev, '🎉 Composite AI Skill Pipeline Execution Completed Successfully!']);
    setPipelineRunning(false);
  };

  const filteredSkills = skills.filter(s => {
    const matchesDomain = selectedDomain === 'ALL' || s.domain === selectedDomain;
    const translatedName = getTranslatedSkillName(s);
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch = !q || 
      s.id.toLowerCase().includes(q) || 
      s.name.toLowerCase().includes(q) ||
      translatedName.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.tags.some(t => t.toLowerCase().includes(q));
    return matchesDomain && matchesSearch;
  });

  return (
    <div className="space-y-4 sm:space-y-6 text-slate-900 dark:text-white w-full max-w-7xl mx-auto overflow-x-hidden">
      
      {/* Top Header Card */}
      <div className="bg-white dark:bg-[#121428] border border-slate-200 dark:border-white/10 p-4 sm:p-6 rounded-2xl sm:rounded-3xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3.5 sm:gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 sm:p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-100 dark:border-indigo-500/30 text-indigo-600 dark:text-indigo-400 flex-shrink-0">
            <Cpu className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
              {labels.pageTitle}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 font-medium mt-0.5 sm:mt-1 leading-relaxed">
              {labels.pageDesc}
            </p>
          </div>
        </div>

        <button
          onClick={runFullDomainPipeline}
          disabled={pipelineRunning}
          className="w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl shadow-md border border-indigo-400/30 flex items-center justify-center gap-2 text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap flex-shrink-0"
        >
          <Play className={`w-4 h-4 ${pipelineRunning ? 'animate-spin' : ''}`} />
          <span>{pipelineRunning ? labels.runningPipeline : labels.runPipeline}</span>
        </button>
      </div>

      {/* Domain Selection Bar */}
      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto pb-1.5 pt-0.5 scrollbar-none flex-nowrap -mx-1 px-1">
        {DOMAINS.map(d => {
          const Icon = d.icon;
          const isSelected = selectedDomain === d.id;
          return (
            <button
              key={d.id}
              onClick={() => setSelectedDomain(d.id)}
              className={`px-3 sm:px-3.5 py-2 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap flex-shrink-0 shadow-xs active:scale-95 ${
                isSelected
                  ? `${d.activeColor} shadow-md`
                  : 'bg-white dark:bg-[#121428] border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{d.label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile Tab Switcher (Visible only on small screens < lg) */}
      <div className="grid grid-cols-2 gap-1 bg-slate-200/70 dark:bg-[#121428] p-1 rounded-2xl lg:hidden border border-slate-300/60 dark:border-white/10 shadow-xs">
        <button
          type="button"
          onClick={() => setMobileActiveTab('EXPLORER')}
          className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
            mobileActiveTab === 'EXPLORER'
              ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>{labels.tabExplorer} ({filteredSkills.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileActiveTab('CONSOLE')}
          className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
            mobileActiveTab === 'CONSOLE'
              ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>{labels.tabConsole} {activeSkill ? `(${activeSkill.domain})` : ''}</span>
        </button>
      </div>

      {/* Workspace Grid Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        
        {/* Left Column: Registered Skills Explorer */}
        <div className={`lg:col-span-5 space-y-3 lg:max-h-[calc(100vh-240px)] lg:overflow-y-auto pr-2 ${mobileActiveTab === 'EXPLORER' ? 'block' : 'hidden lg:block'}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
            <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{labels.registeredSkills} ({filteredSkills.length})</span>
            </h2>

            <div className="relative w-full sm:w-56">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                placeholder={labels.searchPlaceholder}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full bg-white dark:bg-[#121428] border border-slate-300 dark:border-white/10 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 font-medium transition-all shadow-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5"
                  title="Clear search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5 max-h-[600px] lg:max-h-[680px] overflow-y-auto pr-0.5 scrollbar-thin">
            {filteredSkills.length === 0 ? (
              <div className="p-8 text-center bg-white dark:bg-[#121428] rounded-2xl border border-slate-200 dark:border-white/10 text-slate-400 text-xs">
                No AI skills match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              filteredSkills.map(skill => {
                const isSelected = activeSkill?.id === skill.id;
                const displayName = getTranslatedSkillName(skill);
                
                const securityColor = 
                  skill.securityLevel === 'CRITICAL' ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border-rose-300 dark:border-rose-800' :
                  skill.securityLevel === 'HIGH' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border-amber-300 dark:border-amber-800' :
                  skill.securityLevel === 'MEDIUM' ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border-blue-300 dark:border-blue-800' :
                  'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800';

                return (
                  <div
                    key={skill.id}
                    onClick={() => selectSkill(skill, true)}
                    className={`p-3.5 rounded-2xl border cursor-pointer transition-all active:scale-[0.99] ${
                      isSelected
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/40 border-indigo-600 dark:border-indigo-500 shadow-md ring-2 ring-indigo-500/20'
                        : 'bg-white dark:bg-[#121428] border-slate-200 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[10px] sm:text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-500/20 px-2 py-0.5 rounded-md border border-indigo-200 dark:border-indigo-500/30 truncate max-w-[200px]">
                        {skill.id}
                      </span>
                      <span className={`text-[9px] sm:text-[10px] font-black px-2 py-0.5 rounded-full uppercase border flex-shrink-0 ${securityColor}`}>
                        {skill.securityLevel}
                      </span>
                    </div>

                    <h3 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white mb-1 leading-snug">{displayName}</h3>
                    <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mb-2 leading-relaxed">{skill.description}</p>

                    <div className="flex flex-wrap items-center gap-1">
                      {skill.tags.map(t => (
                        <span key={t} className="text-[9px] sm:text-[10px] bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 font-medium px-1.5 py-0.5 rounded">
                          #{t}
                        </span>
                      ))}
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold ml-auto whitespace-nowrap">
                        Role: {skill.policy.requiredRole}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Column: Execution Workspace Console */}
        <div 
          ref={consoleRef}
          className={`lg:col-span-7 lg:sticky lg:top-6 space-y-4 sm:space-y-5 ${mobileActiveTab === 'CONSOLE' ? 'block' : 'hidden lg:block'}`}
        >
          {activeSkill ? (
            <div className="bg-white dark:bg-[#121428] border border-slate-200 dark:border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-sm space-y-4 sm:space-y-5">
              
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-3 sm:pb-4">
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">{activeSkill.id}</span>
                    <span className="text-xs text-slate-500">• v{activeSkill.version}</span>
                  </div>
                  <h2 className="text-sm sm:text-xl font-black text-slate-900 dark:text-white break-words">
                    {getTranslatedSkillName(activeSkill)}
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 mt-0.5">{activeSkill.description}</p>
                </div>

                <button
                  onClick={runSkillExecution}
                  disabled={executing}
                  className="w-full sm:w-auto px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-sm border border-emerald-500/30 flex items-center justify-center gap-2 text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-50 whitespace-nowrap flex-shrink-0"
                >
                  <Play className={`w-3.5 h-3.5 ${executing ? 'animate-spin' : ''}`} />
                  <span>{executing ? labels.executing : labels.executeSkill}</span>
                </button>
              </div>

              {/* Input Editor */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5">
                    <Code className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    <span>{labels.inputParameters}</span>
                  </label>
                  <button
                    onClick={() => setInputJson(JSON.stringify(DEFAULT_SAMPLE_INPUTS[activeSkill.id] || {}, null, 2))}
                    className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline flex items-center gap-1 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" /> {labels.resetSample}
                  </button>
                </div>

                <textarea
                  value={inputJson}
                  onChange={e => setInputJson(e.target.value)}
                  rows={6}
                  className="w-full bg-slate-50 dark:bg-[#0A0C1A] text-slate-800 dark:text-emerald-400 font-mono text-xs sm:text-sm p-3 sm:p-4 rounded-xl border border-slate-200 dark:border-white/10 focus:outline-none focus:ring-2 focus:ring-indigo-500 shadow-inner transition-all scrollbar-thin"
                />
              </div>

              {/* Telemetry Output */}
              <div>
                <label className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-1.5 mb-1.5">
                  <Terminal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{labels.telemetryTitle}</span>
                </label>

                {executionResult ? (
                  <div className="bg-slate-50 dark:bg-[#0A0C1A] border border-slate-200 dark:border-white/10 rounded-xl p-3 sm:p-4 font-mono text-xs space-y-2.5 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-white/10 pb-2">
                      <div className="flex items-center gap-2">
                        {executionResult.success ? (
                          <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-extrabold bg-emerald-100 dark:bg-emerald-950/80 px-2 py-0.5 rounded-md border border-emerald-300 dark:border-emerald-500/30 text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {labels.statusSuccess}
                          </span>
                        ) : (
                          <span className="flex items-center gap-1 text-rose-700 dark:text-rose-400 font-extrabold bg-rose-100 dark:bg-rose-950/80 px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-500/30 text-[11px]">
                            <AlertTriangle className="w-3.5 h-3.5" /> {labels.statusFailed}
                          </span>
                        )}
                        <span className="text-slate-700 dark:text-slate-300 font-bold text-[11px]">Domain: {executionResult.domain}</span>
                      </div>

                      {executionResult.telemetry && (
                        <div className="flex items-center gap-2 text-[10px] sm:text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                          <span className="flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-300">
                            <Clock className="w-3 h-3 text-indigo-500" />
                            {executionResult.telemetry.durationMs} ms
                          </span>
                          <span>•</span>
                          <span className="truncate max-w-[120px]">ID: {executionResult.telemetry.executionId}</span>
                        </div>
                      )}
                    </div>

                    <pre className="text-slate-800 dark:text-emerald-300 overflow-x-auto max-h-60 scrollbar-thin leading-relaxed p-2.5 bg-white dark:bg-black/50 rounded-lg border border-slate-200 dark:border-white/5 font-mono text-[11px] sm:text-xs">
                      {JSON.stringify(executionResult, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <div className="bg-slate-50 dark:bg-slate-950/60 border border-dashed border-slate-300 dark:border-white/10 rounded-xl p-5 text-center text-slate-500 dark:text-slate-400 text-xs">
                    {labels.clickToExecute}
                  </div>
                )}
              </div>

            </div>
          ) : (
            <div className="bg-white dark:bg-[#121428] border border-slate-200 dark:border-white/10 rounded-2xl p-8 text-center text-slate-500 dark:text-slate-400 text-xs">
              Select a skill from the list to open the execution panel.
            </div>
          )}

          {/* Pipeline Logs */}
          {pipelineLogs.length > 0 && (
            <div className="bg-white dark:bg-[#121428] border border-slate-200 dark:border-white/10 rounded-2xl sm:rounded-3xl p-4 sm:p-5 space-y-2 text-slate-900 dark:text-slate-100 shadow-sm">
              <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider flex items-center gap-2">
                <Server className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>{labels.pipelineLogsTitle}</span>
              </h3>
              <div className="bg-slate-50 dark:bg-[#0A0C1A] border border-slate-200 dark:border-white/10 rounded-xl p-3 font-mono text-xs space-y-1 max-h-48 overflow-y-auto">
                {pipelineLogs.map((log, idx) => (
                  <div key={idx} className="text-slate-800 dark:text-slate-200 font-medium leading-relaxed text-[11px]">
                    {log}
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
}
