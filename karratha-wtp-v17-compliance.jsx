/**
 * ═══════════════════════════════════════════════════════════════════════════════
 * KARRATHA WATER TREATMENT PLANT SIMULATOR v17
 * Delta-Canter 20-843A Tricanter + MAK Water DAF System
 * DWER Licence L8332/2009/3 Compliance Module
 * ═══════════════════════════════════════════════════════════════════════════════
 * 
 * MIT License - Copyright (c) 2026 nkrconsultation-droid
 * 
 * PROCESS TRAIN:
 * Feed Tank → Heater → Tricanter → DAF → Evaporation Ponds (P1)
 *                         ↓         ↓           ↓
 *                      Oil Tank   Float    Dust Suppression (P2)
 *                         ↓
 *                      Solids
 * 
 * REGULATORY COMPLIANCE:
 * DWER Licence L8332/2009/3 (amended 20 August 2025)
 * - Category 61: Liquid waste facility (40,000 tonnes/year)
 * - Monitoring Points: P1 (WWTP outflow), P2 (dust suppression)
 * - Parameters: pH, BTEX, COD, Sulphate, TRH, TDS per Table 5
 * - 4 x HDPE lined evaporation ponds, 500mm freeboard required
 * ═══════════════════════════════════════════════════════════════════════════════
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, BarChart, Bar } from 'recharts';
import { Play, Pause, RotateCcw, AlertTriangle, CheckCircle, Clock, Droplets, Thermometer, Gauge, ChevronDown, ChevronRight, FileText, Beaker, TrendingUp, TrendingDown, XCircle, Waves, ArrowRight, Wind, Cylinder, Settings2, Shield, Activity, Clipboard, Database, DollarSign, Zap, Users, FlaskConical } from 'lucide-react';

// ═══════════════════════════════════════════════════════════════════════════════
// UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════════

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const gaussianRandom = (mean, std) => {
  const u1 = Math.random(), u2 = Math.random();
  return mean + std * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
};
const formatTime = (s) => `${Math.floor(s/3600)}:${String(Math.floor((s%3600)/60)).padStart(2,'0')}:${String(Math.floor(s%60)).padStart(2,'0')}`;

// ═══════════════════════════════════════════════════════════════════════════════
// TRICANTER PHYSICS
// ═══════════════════════════════════════════════════════════════════════════════

const calculateInterfaceRadius = (weirRadius, discRadius, waterDensity, oilDensity) => {
  if (waterDensity <= oilDensity) return (weirRadius + discRadius) / 2;
  const num = waterDensity * weirRadius * weirRadius - oilDensity * discRadius * discRadius;
  const den = waterDensity - oilDensity;
  const rIntSq = num / den;
  if (rIntSq <= 0) return Math.min(weirRadius, discRadius) * 0.9;
  return clamp(Math.sqrt(rIntSq), discRadius * 0.9, weirRadius * 1.05);
};

const calculateInterfaceQuality = (interfaceRadius, weirRadius, discRadius) => {
  const optimal = Math.sqrt(discRadius * weirRadius);
  const deviation = Math.abs(interfaceRadius - optimal) / optimal;
  return clamp(Math.exp(-2.5 * deviation), 0.25, 1.0);
};

const calculatePondDepthFactor = (pondDepth) => {
  let factor = Math.sqrt(Math.max(0.1, pondDepth / 80));
  if (pondDepth < 30) factor *= 0.5;
  else if (pondDepth < 50) factor *= 0.75;
  return clamp(factor, 0.4, 1.4);
};

const calculateScrollTorque = ({ solidsFraction, feedFlow, diffSpeed, cakeMoisture, gForce }) => {
  const solidsLoad = 1 + solidsFraction * 12;
  const diffFactor = 0.8 + (diffSpeed / 25) * 0.4;
  const moistFactor = 1 + (1 - cakeMoisture / 100) * 0.4;
  const gFactor = 0.85 + (gForce - 2000) / 2500 * 0.3;
  const flowFactor = 0.7 + (feedFlow / 15) * 0.3;
  return clamp(160 * solidsLoad * diffFactor * moistFactor * gFactor * flowFactor + gaussianRandom(0, 15), 80, 850);
};

const calculateCakeMoisture = ({ diffSpeed, solidsFraction, solidsD50, gForce, bowlTemp }) => {
  const optimalDiff = 10 + solidsFraction * 120 + (solidsD50 > 100 ? 5 : solidsD50 < 50 ? -3 : 0);
  const diffDev = (diffSpeed - optimalDiff) / Math.max(optimalDiff, 1);
  let diffFactor = diffDev > 0 ? 1 + diffDev * 0.4 : Math.max(0.85, 1 + diffDev * 0.2);
  const gFactor = Math.max(0.7, 1.1 - (gForce - 2000) / 3000 * 0.3);
  const tempFactor = Math.max(0.85, 1 - (bowlTemp - 50) / 80 * 0.15);
  const sizeFactor = solidsD50 < 30 ? 1.25 : solidsD50 < 60 ? 1.1 : 1.0;
  return clamp(28 * diffFactor * gFactor * tempFactor * sizeFactor + gaussianRandom(0, 1.5), 12, 55);
};

const calculateOilMoisture = ({ discRadius, interfaceRadius, gForce, bowlTemp, emulsionBreaking, oilViscosity, emulsionStability }) => {
  const discToInt = discRadius - interfaceRadius;
  const discFactor = discToInt > 0 ? 1 + (discToInt / 30) * 1.5 : Math.max(0.6, 1 + discToInt / 50);
  const gFactor = Math.max(0.5, 1.2 - (gForce - 2000) / 3000 * 0.5);
  const tempFactor = Math.max(0.6, 1 - (bowlTemp - 50) / 60 * 0.3);
  const demulFactor = Math.max(0.4, 1 - emulsionBreaking * 0.5 * emulsionStability);
  return clamp(5 * discFactor * gFactor * tempFactor * demulFactor + gaussianRandom(0, 0.8), 0.5, 30);
};

// ═══════════════════════════════════════════════════════════════════════════════
// DAF PHYSICS (Baldwin Industries Style)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Calculate DAF bubble size based on saturator pressure
 * Based on Henry's Law and bubble nucleation theory
 * Typical: 30-100 microns at 4-6 bar
 */
const calculateBubbleSize = (saturatorPressure, temperature) => {
  // Base bubble size decreases with pressure (more dissolved air = smaller bubbles)
  const baseBubble = 120 - saturatorPressure * 15; // microns
  // Temperature effect (higher temp = larger bubbles due to lower solubility)
  const tempFactor = 1 + (temperature - 20) * 0.01;
  return clamp(baseBubble * tempFactor, 20, 150);
};

/**
 * Calculate bubble rise velocity using Stokes Law
 * Modified for bubble swarms
 */
const calculateBubbleRiseVelocity = (bubbleDiameter, waterDensity = 1000) => {
  const bubbleRadius = bubbleDiameter * 1e-6 / 2; // m
  const airDensity = 1.2; // kg/m³
  const waterViscosity = 0.001; // Pa·s at ~20°C
  const g = 9.81;
  
  // Stokes rise velocity for bubble
  const vStokes = (2 * bubbleRadius * bubbleRadius * (waterDensity - airDensity) * g) / (9 * waterViscosity);
  
  // Swarm correction (bubbles rise faster in swarms due to wake effects)
  const swarmFactor = 1.3;
  
  return vStokes * swarmFactor * 1000; // mm/s
};

/**
 * Calculate collision efficiency between bubbles and oil droplets
 * Based on trajectory analysis and interception
 */
const calculateCollisionEfficiency = (bubbleDiameter, dropletDiameter) => {
  const ratio = dropletDiameter / bubbleDiameter;
  // Interception efficiency
  const interception = 1.5 * ratio * ratio;
  // Inertial impaction (for larger droplets)
  const stokes = (dropletDiameter * dropletDiameter * 900 * 0.001) / (18 * 0.001 * bubbleDiameter * 1e-6);
  const inertial = stokes > 0.1 ? Math.pow(stokes / (stokes + 0.5), 2) : 0;
  
  return clamp(interception + inertial, 0.01, 0.95);
};

/**
 * Calculate DAF removal efficiency
 * Based on single collector efficiency model
 */
const calculateDAFEfficiency = ({
  influentOiW,        // mg/L oil in water
  influentTSS,        // mg/L total suspended solids
  saturatorPressure,  // bar
  recycleRatio,       // fraction (0.1-0.5)
  hydraulicLoading,   // m³/m²/h (surface loading rate)
  coagulantDose,      // mg/L
  flocculantDose,     // mg/L
  temperature,        // °C
  oilDropletD50,      // microns (from feed properties)
  retentionTime,      // minutes
}) => {
  // Bubble characteristics
  const bubbleSize = calculateBubbleSize(saturatorPressure, temperature);
  const riseVelocity = calculateBubbleRiseVelocity(bubbleSize);
  
  // Air/water ratio (higher pressure & recycle = more air)
  const airSaturation = 0.02 * saturatorPressure; // kg air/m³ water at pressure
  const airReleased = airSaturation * recycleRatio * 0.8; // 80% release efficiency
  const airWaterRatio = airReleased / 1; // kg air / kg water
  
  // Bubble concentration
  const bubbleVolume = (4/3) * Math.PI * Math.pow(bubbleSize * 1e-6 / 2, 3);
  const bubbleConc = (airReleased / 1.2) / bubbleVolume; // bubbles per m³
  
  // Chemical enhancement
  // Coagulant destabilizes droplets (zeta potential reduction)
  const coagulantEffect = coagulantDose > 0 ? 1 + Math.min(0.4, coagulantDose / 50 * 0.4) : 1;
  // Flocculant increases effective droplet size
  const flocEffect = flocculantDose > 0 ? 1 + Math.min(0.5, flocculantDose / 30 * 0.3) : 1;
  const effectiveDropletSize = oilDropletD50 * flocEffect;
  
  // Collision efficiency
  const collisionEff = calculateCollisionEfficiency(bubbleSize, effectiveDropletSize);
  
  // Attachment efficiency (fraction of collisions that result in attachment)
  // Improved by coagulant (reduces surface charge)
  const attachmentEff = 0.3 * coagulantEffect;
  
  // Single collector efficiency
  const singleCollectorEff = collisionEff * attachmentEff;
  
  // Number of "collectors" (bubbles) encountered
  // Based on retention time and bubble concentration
  const effectivePath = riseVelocity * retentionTime * 60 / 1000; // m
  const collectorsEncountered = bubbleConc * effectivePath * bubbleVolume * 1e9;
  
  // Overall removal efficiency (first-order kinetics)
  const removalFactor = singleCollectorEff * collectorsEncountered * 0.001;
  let oilRemovalEff = (1 - Math.exp(-removalFactor)) * 100;
  
  // Hydraulic loading correction (higher loading = less time = lower efficiency)
  const loadingFactor = Math.max(0.5, 1 - (hydraulicLoading - 3) * 0.1);
  oilRemovalEff *= loadingFactor;
  
  // TSS removal (typically better than oil due to larger particles)
  let tssRemovalEff = oilRemovalEff * 1.15; // TSS typically removed 15% better
  
  // Clamp efficiencies
  oilRemovalEff = clamp(oilRemovalEff + gaussianRandom(0, 2), 40, 98);
  tssRemovalEff = clamp(tssRemovalEff + gaussianRandom(0, 1.5), 50, 99);
  
  // Calculate effluent quality
  const effluentOiW = influentOiW * (1 - oilRemovalEff / 100);
  const effluentTSS = influentTSS * (1 - tssRemovalEff / 100);
  
  // Float production (oil + solids + water entrainment)
  const oilRemoved = influentOiW * (oilRemovalEff / 100) / 1000; // kg/m³
  const solidsRemoved = influentTSS * (tssRemovalEff / 100) / 1000;
  const floatWaterContent = 0.85; // 85% water in float typically
  const floatProduction = (oilRemoved + solidsRemoved) / (1 - floatWaterContent); // kg/m³ feed
  
  return {
    oilRemovalEff,
    tssRemovalEff,
    effluentOiW,
    effluentTSS,
    bubbleSize,
    riseVelocity,
    airWaterRatio: airWaterRatio * 1000, // g/kg
    floatProduction, // kg/m³
  };
};

// ═══════════════════════════════════════════════════════════════════════════════
// FEEDSTOCK TYPES
// ═══════════════════════════════════════════════════════════════════════════════

const FEEDSTOCK_TYPES = {
  refinerySlop: {
    name: 'Refinery Slop Oil', water: 0.75, oil: 0.20, solids: 0.05,
    oilViscosity: 45, emulsionStability: 0.3, oilDropletD50: 30, solidsD50: 80,
    oilDensity: 890, solidsDensity: 2650, salinity: 35000,
  },
  producedWater: {
    name: 'Produced Water', water: 0.92, oil: 0.05, solids: 0.03,
    oilViscosity: 25, emulsionStability: 0.2, oilDropletD50: 20, solidsD50: 50,
    oilDensity: 850, solidsDensity: 2400, salinity: 80000,
  },
  tankBottom: {
    name: 'Tank Bottom Sludge', water: 0.45, oil: 0.35, solids: 0.20,
    oilViscosity: 150, emulsionStability: 0.6, oilDropletD50: 15, solidsD50: 120,
    oilDensity: 920, solidsDensity: 2800, salinity: 25000,
  },
  emulsionPhase: {
    name: 'Emulsion Phase (Rag)', water: 0.50, oil: 0.45, solids: 0.05,
    oilViscosity: 200, emulsionStability: 0.85, oilDropletD50: 8, solidsD50: 40,
    oilDensity: 900, solidsDensity: 2500, salinity: 45000,
  },
  miningTailings: {
    name: 'Mining Process Water', water: 0.80, oil: 0.02, solids: 0.18,
    oilViscosity: 20, emulsionStability: 0.15, oilDropletD50: 40, solidsD50: 200,
    oilDensity: 860, solidsDensity: 3200, salinity: 15000,
  },
};

const BATCH_PHASES = [
  { name: 'Water Wash', waterMult: 1.2, oilMult: 0.3, solidsMult: 0.5, duration: 1800 },
  { name: 'Oil Rich', waterMult: 0.6, oilMult: 1.8, solidsMult: 0.7, duration: 3600 },
  { name: 'Emulsion', waterMult: 0.8, oilMult: 1.5, solidsMult: 0.8, emulsionMult: 2.5, duration: 2400 },
  { name: 'Sediment', waterMult: 0.5, oilMult: 0.5, solidsMult: 3.0, duration: 1800 },
  { name: 'Final Rinse', waterMult: 1.4, oilMult: 0.2, solidsMult: 0.3, duration: 1200 },
];

// ═══════════════════════════════════════════════════════════════════════════════
// DWER LICENCE L8332/2009/3 COMPLIANCE PARAMETERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Licence Details:
 * - Holder: Cleanaway Co Pty Ltd
 * - Premises: Karratha Liquid Waste Treatment and Waste Transfer Station
 * - Duration: 30/03/2015 to 29/03/2031
 * - Category 61: 40,000 tonnes/year liquid waste
 * - Category 61A: 40,000 tonnes/year solid waste
 */

const DWER_LICENCE = {
  number: 'L8332/2009/3',
  holder: 'Cleanaway Co Pty Ltd',
  amendmentDate: '20/08/2025',
  expiry: '29/03/2031',
  liquidCapacity: 40000, // tonnes per annual period
  solidCapacity: 40000,  // tonnes per annual period
  wwtpCapacity: 300,     // m³ per day (Table 2)
  hydrocycloneRate: 24,  // m³ per hour (Table 2)
};

// Table 5: Process Monitoring Requirements
const DWER_MONITORING = {
  P1: {
    name: 'WWTP Outflow to Evaporation Ponds',
    location: 'Post-DAF, pre-pond transfer',
    parameters: {
      pH: { unit: 'pH units', method: 'In-situ', frequency: 'Monthly', min: 6.0, max: 9.0 },
      BTEX: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 1.0 },
      COD: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 500 },
      sulphate: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 1000 },
      TRH: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 30 }, // Total Recoverable Hydrocarbons
    },
  },
  P2: {
    name: 'Treated Wastewater for Dust Suppression',
    location: 'Holding tanks at tank farm',
    parameters: {
      pH: { unit: 'pH units', method: 'In-situ', frequency: 'Monthly', min: 6.0, max: 9.0 },
      TDS: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 5000 },
      TRH: { unit: 'mg/L', method: 'NATA Lab', frequency: 'Monthly', limit: 10 }, // Stricter for land application
    },
  },
};

// Table 3: Evaporation Pond Requirements  
const EVAP_PONDS = {
  count: 4,
  lining: 'HDPE',
  freeboard: 500, // mm minimum
  ponds: [
    { id: 'EP-1', capacity: 1850, currentLevel: 45 },
    { id: 'EP-2', capacity: 2600, currentLevel: 52 },
    { id: 'EP-3', capacity: 1850, currentLevel: 38 },
    { id: 'EP-4', capacity: 5800, currentLevel: 28 }, // New pond authorised Aug 2025
  ],
};

// Waste codes commonly processed (Table 1)
const WASTE_CODES = {
  J100: 'Waste oil',
  J120: 'Oil/water mixture',
  J130: 'Oil from oil/water separator',
  K110: 'Grease trap waste',
  K200: 'Septage',
  L100: 'Industrial washwater',
  N140: 'Oil contaminated soil',
};

// ═══════════════════════════════════════════════════════════════════════════════
// COMMERCIAL & OPERATING COSTS (EDITABLE)
// ═══════════════════════════════════════════════════════════════════════════════

const INITIAL_COSTS = {
  // 4.1 Electricity Costs
  electricity: {
    baseRate: 0.34,      // $/kWh - Standard daytime
    peakRate: 0.45,      // $/kWh - 14:00-20:00
    altRate: 0.34,       // $/kWh - Alternative default
    engineeringRate: 0.28, // $/kWh - WA commercial
  },
  
  // 4.2 Chemical Costs
  chemicals: {
    demulsifier: 8.5,    // $/L
    flocculant: 3.2,     // $/kg
    coagulant: 2.2,      // $/kg
    acid: 1.5,           // $/L
    caustic: 1.8,        // $/L
    generic: 2.5,        // $/kg
  },
  
  // 4.3 Disposal & Waste Costs
  disposal: {
    sludgePrimary: 180,  // $/m³
    sludgeAlt: 270,      // $/m³
    sludgeEngineering: 150, // $/m³
    oilyWaste: 250,      // $/m³
    waterTreatment: 2.5, // $/m³
    waterTreatmentAlt: 3.5, // $/m³
    pondDisposal: 3.5,   // $/m³
  },
  
  // 4.4 Labour Costs
  labour: {
    operatorRate: 140,   // $/hr
    maintenanceRate: 160, // $/hr
    altLabourRate: 180,  // $/hr
    operatorsPerShift: 1, // count
    dailyHours: 4,       // hrs/day
  },
  
  // 4.5 Revenue & Product Value
  revenue: {
    treatmentFee: 0.32,  // $/L incoming waste (gate fee)
  },
  
  // 4.6 Feedstock-Specific Oil Values
  feedstockOilValues: {
    washWater: { oilValue: 350, oilContent: 2.5 },
    refinerySlop: { oilValue: 450, oilContent: 8.0 },
    tankBottoms: { oilValue: 280, oilContent: 15.0 },
    producedWater: { oilValue: 400, oilContent: 1.5 },
    lightCrude: { oilValue: 520, oilContent: 25.0 },
    heavyCrude: { oilValue: 380, oilContent: 20.0 },
  },
  
  // 4.7 Transport Costs
  transport: {
    kalgoorlie: { cost: 220, distance: 1200 },  // $/m³, km
    perth: { cost: 280, distance: 1500 },
    local: { cost: 80, distance: 50 },
    portHedland: { cost: 150, distance: 240 },
  },
  
  // 4.8 Maintenance Costs
  maintenance: {
    maintenanceFactor: 0.02, // %/year (2% of CAPEX)
    hourlyAllowance: 5,      // $/hr operating contingency
    quarterlyInterval: 500,  // hours
    annualInterval: 2000,    // hours
  },
};

// ═══════════════════════════════════════════════════════════════════════════════
// CHEMICAL DOSING SYSTEM
// ═══════════════════════════════════════════════════════════════════════════════

const INITIAL_CHEMICALS = {
  demulsifier: {
    id: 'CHEM-001',
    name: 'Demulsifier',
    mode: 'RATIO',           // MANUAL, RATIO, FEEDBACK, CASCADE
    enabled: true,
    setpoint: 50,            // ppm or ratio depending on mode
    ratioBase: 'oil',        // oil, solids, flow
    ratioPpm: 50,            // ppm per % oil
    actualDose: 50,          // ppm
    pumpRate: 0,             // L/h
    pumpCapacity: 10,        // L/h max
    inventory: 1000,         // L
    unitCost: 8.5,           // $/L
    sessionCost: 0,
    langmuirK: 0.05,         // adsorption constant
    optimalMin: 20,
    optimalMax: 150,
  },
  flocculant: {
    id: 'CHEM-002',
    name: 'Polymer Flocculant',
    mode: 'RATIO',
    enabled: true,
    setpoint: 20,
    ratioBase: 'solids',
    ratioPpm: 20,            // ppm per % solids
    actualDose: 0,
    pumpRate: 0,
    pumpCapacity: 5,
    inventory: 500,
    unitCost: 3.2,           // $/kg (powder)
    sessionCost: 0,
    flocSizeMult: 1.0,
    effectiveness: 80,
    bridgingFactor: 2.5,
    overdoseThreshold: 100,
  },
  ferric: {
    id: 'CHEM-003',
    name: 'Ferric Chloride',
    mode: 'FEEDBACK',
    enabled: true,
    setpoint: 0,             // target zeta potential (mV)
    targetZeta: 0,           // mV (isoelectric point)
    actualDose: 0,
    pumpRate: 0,
    pumpCapacity: 20,
    inventory: 2000,
    unitCost: 2.2,           // $/kg
    sessionCost: 0,
    zetaPotential: -25,      // current mV
    effectiveness: 75,
    valence: 3,              // Fe3+
  },
  acid: {
    id: 'CHEM-004',
    name: 'Sulfuric Acid',
    mode: 'CASCADE',
    enabled: true,
    setpoint: 7.0,           // target pH
    currentPH: 7.2,
    doseRate: 0,             // mL/m³
    pumpRate: 0,
    pumpCapacity: 5,
    inventory: 500,
    unitCost: 1.5,           // $/L
    sessionCost: 0,
    bufferCapacity: 0.02,    // mol/L/pH
  },
  caustic: {
    id: 'CHEM-005',
    name: 'Caustic Soda',
    mode: 'CASCADE',
    enabled: true,
    setpoint: 7.0,           // target pH
    currentPH: 7.2,
    doseRate: 0,
    pumpRate: 0,
    pumpCapacity: 5,
    inventory: 500,
    unitCost: 1.8,           // $/L
    sessionCost: 0,
    bufferCapacity: 0.02,
  },
  scaleInhibitor: {
    id: 'CHEM-006',
    name: 'Phosphonate Scale Inhibitor',
    mode: 'FIXED',
    enabled: true,
    setpoint: 5,             // fixed ppm
    actualDose: 5,
    pumpRate: 0,
    pumpCapacity: 2,
    inventory: 200,
    unitCost: 12.0,          // $/L
    sessionCost: 0,
    lsi: 0,                  // Langelier Saturation Index
    effectiveness: 95,
    lsiThreshold: 2.5,
  },
  antifoam: {
    id: 'CHEM-007',
    name: 'Silicone Antifoam',
    mode: 'MANUAL',
    enabled: true,
    setpoint: 10,            // ppm
    actualDose: 10,
    pumpRate: 0,
    pumpCapacity: 1,
    inventory: 100,
    unitCost: 15.0,          // $/L
    sessionCost: 0,
    foamLevel: 10,           // %
    effectiveness: 85,
    persistence: 0.85,
    breakTime: 5,            // seconds
  },
};

// ═══════════════════════════════════════════════════════════════════════════════
// INITIAL STATE
// ═══════════════════════════════════════════════════════════════════════════════

const INITIAL_EQUIPMENT = {
  // Tricanter Centrifuge (Flottweg 20-843A)
  heaterCapacity: 150, heaterEfficiency: 92, heaterMaxTemp: 95, heaterTimeConstant: 180,
  maxRPM: 3600, minRPM: 2200, maxFlow: 30, bowlDiameter: 520, bowlLength: 1800,
  tricanterMotor: 45, // kW - main drive
  
  // ═══════════════════════════════════════════════════════════════════════════
  // SITE POWER DEMAND EQUIPMENT
  // ═══════════════════════════════════════════════════════════════════════════
  
  // Compressed Air System - BOGE S-91 Screw Compressor
  compressor: {
    make: 'BOGE',
    model: 'S-91',
    type: 'Oil-injected Rotary Screw',
    motorPower: 90,         // kW rated
    fad: 15.5,              // m³/min Free Air Delivery @ 10 bar
    pressure: 10,           // bar working pressure
    vsd: true,              // Variable Speed Drive
    loadMin: 25,            // % minimum load (VSD)
    loadMax: 100,           // %
    currentLoad: 60,        // % typical operating load
    receiver: 2000,         // L air receiver tank (2000L as specified)
    dryer: true,            // Integrated refrigerant dryer
    // Air demand breakdown (typical at 7 bar instrument air)
    airDemand: {
      instruments: 2.0,     // m³/min - control valves, analyzers, bubbler level
      dafSaturator: 0,      // m³/min - calculated dynamically from recycle flow
      pneumaticTools: 1.5,  // m³/min - intermittent
      airOperatedPumps: 2.0, // m³/min - AODD pumps if fitted
      leakage: 0.5,         // m³/min - typical 5-10% system leakage
      safety: 1.0,          // m³/min - margin
    },
  },
  
  // Feed Pump - Seepex Progressive Cavity
  feedPump: {
    make: 'Seepex',
    model: 'BN 35-6L',
    type: 'Progressive Cavity',
    motorPower: 11,         // kW
    maxFlow: 25,            // m³/h
    maxPressure: 12,        // bar
    speed: 280,             // RPM max
    efficiency: 0.75,       // typical PCP efficiency
  },
  
  // Oil Transfer Pump - Gear pump for recovered oil
  oilTransferPump: {
    make: 'Viking',
    model: 'SG-0510',
    type: 'Internal Gear',
    motorPower: 4,          // kW
    maxFlow: 15,            // m³/h
    viscosityRange: '1-100000', // cSt
  },
  
  // Water Transfer Pump - to evaporation ponds
  waterTransferPump: {
    make: 'Grundfos',
    model: 'NB 50-200',
    type: 'End-suction Centrifugal',
    motorPower: 7.5,        // kW
    maxFlow: 60,            // m³/h
    head: 32,               // m
    efficiency: 0.78,
  },
  
  // Sludge/Float Pump - DAF float & solids
  sludgePump: {
    make: 'Mono',
    model: 'CML 263',
    type: 'Progressive Cavity',
    motorPower: 5.5,        // kW
    maxFlow: 12,            // m³/h
    solidsHandling: 25,     // % max solids
  },
  
  // Chemical Dosing Pumps - Prominent Sigma metering
  chemicalPumps: {
    make: 'ProMinent',
    model: 'Sigma S2Cb',
    type: 'Solenoid Diaphragm',
    powerPerPump: 0.37,     // kW each
    count: 7,               // number of pumps
    totalPower: 2.6,        // kW total
    maxFlow: 32,            // L/h per pump
  },
  
  // DAF System pumps & blowers
  dafSystem: {
    saturatorPump: 3,       // kW - recycle pump
    airCompressor: 2.2,     // kW - small dedicated compressor
    skimmerDrive: 0.75,     // kW
    totalPower: 5.95,       // kW
  },
  
  // Instrumentation & Controls
  instrumentation: {
    plcPanel: 0.5,          // kW - Allen Bradley PLC
    scadaServer: 0.3,       // kW
    analyzers: 1.2,         // kW - pH, turbidity, OiW analyzers
    transmitters: 0.3,      // kW - level, pressure, flow transmitters
    networkSwitch: 0.1,     // kW
    totalPower: 2.4,        // kW
  },
  
  // Lighting - LED industrial
  lighting: {
    processArea: 2.5,       // kW
    tankFarm: 1.0,          // kW
    controlRoom: 0.5,       // kW
    external: 1.0,          // kW - security/area lighting
    totalPower: 5.0,        // kW
  },
  
  // HVAC - Critical for Karratha climate (45°C+ summers)
  hvac: {
    controlRoomAC: 8,       // kW - 24kW cooling capacity
    mccRoomAC: 4,           // kW - MCC cooling
    ventilation: 2,         // kW - exhaust fans
    airCurtain: 1,          // kW
    totalPower: 15,         // kW
  },
  
  // Miscellaneous
  misc: {
    craneHoist: 3,          // kW (intermittent)
    workshopTools: 2,       // kW (intermittent)
    waterHeater: 2.4,       // kW - amenities
    safetyShowers: 0,       // gravity fed
    totalPower: 2.4,        // kW continuous equivalent
  },
};

const INITIAL_TRICANTER = {
  bowlRadius: 260, clarifierLength: 1500,
  weirPlateRadius: 180, weirPlateMin: 120, weirPlateMax: 220,
  paringDiscRadius: 120, paringDiscMin: 80, paringDiscMax: 160,
  diffSpeedSetpoint: 15, diffSpeedMin: 2, diffSpeedMax: 45,
  torqueWarning: 550, torqueAlarm: 650, torqueTrip: 715,
};

const INITIAL_DAF = {
  // Baldwin DAF-15 specifications (15 m³/h nominal)
  enabled: true,
  surfaceArea: 5, // m² (flotation cell area)
  depth: 2.5, // m
  volume: 12.5, // m³
  
  // Operating parameters
  saturatorPressure: 5.0, // bar (4-6 typical) - supplied from main BOGE compressor
  recycleRatio: 0.30, // 30% recycle (20-50% typical)
  hydraulicLoading: 3.0, // m³/m²/h (surface loading rate)
  retentionTime: 20, // minutes
  
  // Air Dissolution System (Henry's Law based)
  // At 5 bar, air solubility ~90 mL/L water (at 20°C)
  // Release efficiency ~85%, so ~76 mL air released per L recycle water
  airSaturation: {
    henrysConstant: 0.018,    // mL air / L water / bar (at 20°C)
    releaseEfficiency: 0.85,  // 85% of dissolved air released as microbubbles
    bubbleSizeTarget: 40,     // μm (30-50 typical for good flotation)
    airToSolidsRatio: 0.03,   // lb air / lb solids (0.015-0.04 range)
  },
  
  // Saturator vessel
  saturator: {
    volume: 200,              // L pressure vessel
    pressure: 5,              // bar operating
    packingType: 'Pall rings',
    efficiency: 0.90,         // 90% saturation efficiency
  },
  
  // Chemical dosing
  coagulantDose: 30, // mg/L (PAC or FeCl3)
  flocculantDose: 2, // mg/L (polyelectrolyte)
  
  // Skimmer
  skimmerSpeed: 50, // % (0-100)
  floatThickness: 50, // mm target
  
  // Limits
  minPressure: 3.5,
  maxPressure: 6.5,
};

const INITIAL_TARGETS = {
  oilEff: 95, solidsEff: 95, waterQuality: 500, cakeMoisture: 20, oilMoisture: 10,
  maxVib: 4.5, dafEffluent: 15, // DAF target: <15 mg/L OiW
  // DWER L8332/2009/3 Licence Limits
  P1_TRH: 500,   // mg/L - Total Recoverable Hydrocarbons to evap ponds (discharge limit)
  P1_COD: 500,   // mg/L - Chemical Oxygen Demand
  P1_BTEX: 1.0,  // mg/L - Benzene, Toluene, Ethylbenzene, Xylene
  P2_TRH: 10,    // mg/L - TRH for dust suppression (stricter for land application)
  P2_TDS: 5000,  // mg/L - Total Dissolved Solids
  pH_min: 6.0,
  pH_max: 9.0,
  pondFreeboard: 500, // mm minimum
};

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export default function KarrathaWTPSimulator() {
  // Simulation state
  const [isRunning, setIsRunning] = useState(false);
  const [simTime, setSimTime] = useState(0);
  const [simSpeed, setSimSpeed] = useState(10);
  const [activeTab, setActiveTab] = useState('process');

  // Equipment
  const [equipment] = useState(INITIAL_EQUIPMENT);
  const [tricanter, setTricanter] = useState(INITIAL_TRICANTER);
  const [daf, setDaf] = useState(INITIAL_DAF);
  const [targets] = useState(INITIAL_TARGETS);
  const [costs, setCosts] = useState(INITIAL_COSTS);
  const [chemicals, setChemicals] = useState(INITIAL_CHEMICALS);

  // Feedstock
  const [selectedFeedstock, setSelectedFeedstock] = useState('refinerySlop');
  const [feedProps, setFeedProps] = useState({
    waterFraction: 0.75, oilFraction: 0.20, solidsFraction: 0.05,
    oilViscosity: 45, emulsionStability: 0.3, oilDropletD50: 30, solidsD50: 80,
    oilDensity: 890, waterDensity: 1020, solidsDensity: 2650, salinity: 35000,
    demulsifierDose: 50, demulsifierEff: 0.7,
  });

  // Tanks & Pond
  const [feedTank, setFeedTank] = useState({ level: 100, volume: 55, temp: 28 });
  const [oilTank, setOilTank] = useState({ level: 0, volume: 55, quality: 'Good' });
  const [floatTank, setFloatTank] = useState({ level: 0, volume: 10 }); // DAF float collection
  const [pond, setPond] = useState({ level: 0, volume: 8000, tph: 0, overflow: false });

  // Batch mode
  const [isBatchMode, setIsBatchMode] = useState(false);
  const [batchPhase, setBatchPhase] = useState(0);
  const [batchProgress, setBatchProgress] = useState(0);

  // Process state
  const [proc, setProc] = useState({
    // Heater
    feedTemp: 28, heaterTemp: 65, bowlTemp: 63, feedFlow: 12,
    // Centrifuge
    bowlSpeed: 3200, diffSpeed: 15, vibration: 3.2, gForce: 2800,
    oilEff: 92, solidsEff: 96,
    centrifugeOiW: 180, centrifugeTSS: 45, // Centrifuge effluent quality
    oilOut: 2.4, waterOut: 9.0, solidsOut: 0.6,
    interfaceRadius: 150, interfaceQuality: 0.90, pondDepth: 80,
    scrollTorque: 250, scrollTorquePct: 38,
    oilMoisture: 5.5, cakeMoisture: 22,
    // DAF
    dafInfluentFlow: 9.0,
    dafOilRemoval: 85, dafTSSRemoval: 90,
    dafEffluentOiW: 25, dafEffluentTSS: 5,
    dafBubbleSize: 50, dafFloatRate: 0.5,
    // Final
    finalTPH: 25, // After DAF
    heaterPower: 60, motorPower: 75, dafPower: 8, totalPower: 143,
    pH: 7.2, turbidity: 15,
    // DWER L8332/2009/3 Monitoring Parameters
    // P1 - WWTP Outflow to Evaporation Ponds
    P1_pH: 7.2,
    P1_BTEX: 0.3,     // mg/L (Benzene, Toluene, Ethylbenzene, Xylene)
    P1_COD: 180,      // mg/L (Chemical Oxygen Demand)
    P1_sulphate: 450, // mg/L
    P1_TRH: 18,       // mg/L (Total Recoverable Hydrocarbons)
    // P2 - Treated Wastewater for Dust Suppression
    P2_pH: 7.4,
    P2_TDS: 3200,     // mg/L (Total Dissolved Solids)
    P2_TRH: 8,        // mg/L (stricter limit for land application)
  });

  // Evaporation ponds state (4 HDPE-lined ponds per licence)
  const [evapPonds, setEvapPonds] = useState([
    { id: 'EP-01', capacity: 1850, level: 25, freeboard: 1200, temp: 32, totalReceived: 0, currentFlow: 0 },
    { id: 'EP-02', capacity: 2600, level: 15, freeboard: 1200, temp: 31, totalReceived: 0, currentFlow: 0 },
    { id: 'EP-03', capacity: 1850, level: 10, freeboard: 1200, temp: 33, totalReceived: 0, currentFlow: 0 },
    { id: 'EP-04', capacity: 5800, level: 5, freeboard: 1500, temp: 30, totalReceived: 0, currentFlow: 0 }, // New Aug 2025
  ]);
  
  // Active discharge destination (default EP-01)
  const [activeDischarge, setActiveDischarge] = useState('EP-01');

  // DWER compliance tracking
  const [compliance, setCompliance] = useState({
    lastSample: Date.now() - 86400000 * 15, // 15 days ago
    samplesDue: false,
    annualThroughput: 12500, // tonnes YTD
    annualLimit: 40000,
    exceedances: [],
    aacr_submitted: true, // Annual Audit Compliance Report
  });

  // Control loops
  const [loops, setLoops] = useState({
    TIC: { tag: 'TIC-001', pv: 65, sp: 65, op: 50, mode: 'AUTO' },
    FIC: { tag: 'FIC-001', pv: 12, sp: 12, op: 40, mode: 'AUTO' },
    SIC: { tag: 'SIC-001', pv: 3200, sp: 3200, op: 72, mode: 'AUTO' },
  });

  // Totals & trends
  const [totals, setTotals] = useState({ feed: 0, water: 0, oil: 0, solids: 0, float: 0, energy: 0, runTime: 0 });
  const [trendData, setTrendData] = useState([]);
  const [reportEvents, setReportEvents] = useState([]);
  const [alarms, setAlarms] = useState([]);

  const lastUpdate = useRef(Date.now());
  const animRef = useRef();

  // Apply feedstock
  const applyFeedstock = useCallback((key) => {
    const f = FEEDSTOCK_TYPES[key];
    setFeedProps(prev => ({
      ...prev, waterFraction: f.water, oilFraction: f.oil, solidsFraction: f.solids,
      oilViscosity: f.oilViscosity, emulsionStability: f.emulsionStability,
      oilDropletD50: f.oilDropletD50, solidsD50: f.solidsD50,
      oilDensity: f.oilDensity, solidsDensity: f.solidsDensity, salinity: f.salinity,
    }));
    setSelectedFeedstock(key);
    addEvent('CONFIG', `Feedstock: ${f.name}`);
  }, []);

  const addEvent = useCallback((type, message) => {
    setReportEvents(prev => [...prev.slice(-99), { time: simTime, type, message }]);
  }, [simTime]);

  // Main simulation tick
  const tick = useCallback(() => {
    const now = Date.now();
    const realDt = (now - lastUpdate.current) / 1000;
    const dt = realDt * simSpeed;
    lastUpdate.current = now;

    setSimTime(prev => prev + dt);

    // Batch phase progression
    if (isBatchMode && feedTank.level > 5) {
      setBatchProgress(prev => {
        const newProg = prev + dt;
        const phase = BATCH_PHASES[batchPhase];
        if (newProg >= phase.duration && batchPhase < BATCH_PHASES.length - 1) {
          setBatchPhase(p => p + 1);
          addEvent('BATCH', `Phase: ${BATCH_PHASES[batchPhase + 1].name}`);
          return 0;
        }
        return newProg;
      });
    }

    // Get feed composition
    let waterFrac = feedProps.waterFraction;
    let oilFrac = feedProps.oilFraction;
    let solidsFrac = feedProps.solidsFraction;
    let emulStab = feedProps.emulsionStability;

    if (isBatchMode) {
      const phase = BATCH_PHASES[batchPhase];
      const base = FEEDSTOCK_TYPES[selectedFeedstock];
      waterFrac = clamp(base.water * phase.waterMult, 0.1, 0.95);
      oilFrac = clamp(base.oil * phase.oilMult, 0.01, 0.5);
      solidsFrac = clamp(base.solids * phase.solidsMult, 0.01, 0.4);
      const total = waterFrac + oilFrac + solidsFrac;
      waterFrac /= total; oilFrac /= total; solidsFrac /= total;
      if (phase.emulsionMult) emulStab = clamp(feedProps.emulsionStability * phase.emulsionMult, 0, 0.95);
    }

    setProc(prev => {
      const s = { ...prev };

      // ═══════════════════════════════════════════════════════════════════════
      // CHEMICAL DOSING CALCULATIONS (runs every tick)
      // ═══════════════════════════════════════════════════════════════════════
      
      // Calculate actual doses based on mode and process conditions
      const feedFlowLph = s.feedFlow * 1000; // L/h for dosing calcs
      
      // DEMULSIFIER - RATIO mode: dose based on oil content
      let demulActualDose = 0;
      let demulPumpRate = 0;
      if (chemicals.demulsifier.enabled && s.feedFlow > 0) {
        if (chemicals.demulsifier.mode === 'RATIO') {
          demulActualDose = chemicals.demulsifier.ratioPpm * (oilFrac * 100); // ppm per % oil
        } else if (chemicals.demulsifier.mode === 'MANUAL' || chemicals.demulsifier.mode === 'FIXED') {
          demulActualDose = chemicals.demulsifier.setpoint;
        } else if (chemicals.demulsifier.mode === 'FEEDBACK') {
          // Adjust based on emulsion stability feedback
          demulActualDose = chemicals.demulsifier.setpoint * (1 + emulStab);
        } else if (chemicals.demulsifier.mode === 'CASCADE') {
          demulActualDose = chemicals.demulsifier.setpoint * (1 + (1 - s.oilEff/100) * 2);
        }
        demulActualDose = clamp(demulActualDose, 0, chemicals.demulsifier.optimalMax);
        demulPumpRate = (demulActualDose / 1e6) * feedFlowLph; // L/h
      }
      
      // FLOCCULANT - RATIO mode: dose based on solids content
      let flocActualDose = 0;
      let flocPumpRate = 0;
      if (chemicals.flocculant.enabled && s.feedFlow > 0) {
        if (chemicals.flocculant.mode === 'RATIO') {
          flocActualDose = chemicals.flocculant.ratioPpm * (solidsFrac * 100);
        } else if (chemicals.flocculant.mode === 'MANUAL' || chemicals.flocculant.mode === 'FIXED') {
          flocActualDose = chemicals.flocculant.setpoint;
        } else if (chemicals.flocculant.mode === 'FEEDBACK') {
          flocActualDose = chemicals.flocculant.setpoint * (1 + s.centrifugeTSS/200);
        } else if (chemicals.flocculant.mode === 'CASCADE') {
          flocActualDose = chemicals.flocculant.setpoint * (1 + (1 - s.solidsEff/100) * 3);
        }
        flocActualDose = clamp(flocActualDose, 0, chemicals.flocculant.overdoseThreshold);
        flocPumpRate = (flocActualDose / 1e6) * feedFlowLph;
      }
      
      // FERRIC CHLORIDE - FEEDBACK mode: target zeta potential
      let ferricActualDose = 0;
      let ferricPumpRate = 0;
      const currentZeta = -25 + (chemicals.ferric.actualDose || 0) * 0.5;
      if (chemicals.ferric.enabled && s.feedFlow > 0) {
        if (chemicals.ferric.mode === 'FEEDBACK') {
          const zetaError = chemicals.ferric.targetZeta - currentZeta;
          ferricActualDose = clamp(chemicals.ferric.actualDose + zetaError * 0.5, 0, 100);
        } else if (chemicals.ferric.mode === 'RATIO') {
          ferricActualDose = chemicals.ferric.setpoint * (oilFrac * 100);
        } else {
          ferricActualDose = chemicals.ferric.setpoint;
        }
        ferricPumpRate = (ferricActualDose / 1e6) * feedFlowLph;
      }
      
      // ACID/CAUSTIC - CASCADE pH control
      let acidDoseRate = 0;
      let causticDoseRate = 0;
      const currentPH = s.pH || 7.2;
      if (chemicals.acid.enabled || chemicals.caustic.enabled) {
        const targetPH = chemicals.acid.setpoint || chemicals.caustic.setpoint || 7.0;
        const pHError = currentPH - targetPH;
        
        if (pHError > 0.1 && chemicals.acid.enabled) {
          // pH too high, add acid
          acidDoseRate = clamp(pHError * 10 / chemicals.acid.bufferCapacity, 0, 50);
        } else if (pHError < -0.1 && chemicals.caustic.enabled) {
          // pH too low, add caustic
          causticDoseRate = clamp(-pHError * 10 / chemicals.caustic.bufferCapacity, 0, 50);
        }
      }
      
      // SCALE INHIBITOR - Fixed or adaptive
      let scaleActualDose = chemicals.scaleInhibitor.setpoint;
      const calcLSI = (currentPH - 7.0) * 0.5;
      if (chemicals.scaleInhibitor.mode === 'FEEDBACK' && calcLSI > 0) {
        scaleActualDose = chemicals.scaleInhibitor.setpoint * (1 + calcLSI);
      }
      
      // ANTIFOAM - Manual or feedback based on foam level
      let antifoamActualDose = chemicals.antifoam.setpoint;
      const calcFoamLevel = 20 - (chemicals.antifoam.actualDose || 0) * chemicals.antifoam.effectiveness / 100 * 2;
      if (chemicals.antifoam.mode === 'FEEDBACK' && calcFoamLevel > 10) {
        antifoamActualDose = chemicals.antifoam.setpoint * (1 + (calcFoamLevel - 10) / 20);
      }

      // Store calculated values for use in process calcs
      s.chemDemulDose = demulActualDose;
      s.chemFlocDose = flocActualDose;
      s.chemFerricDose = ferricActualDose;
      s.chemAcidRate = acidDoseRate;
      s.chemCausticRate = causticDoseRate;
      s.chemScaleDose = scaleActualDose;
      s.chemAntifoamDose = antifoamActualDose;
      s.chemZetaPotential = -25 + ferricActualDose * 0.5;
      s.chemFlocSize = 80 * (1 + flocActualDose / 100 * 0.5);

      // === HEATER ===
      s.heaterTemp += (loops.TIC.sp - s.heaterTemp) * (1 - Math.exp(-dt / equipment.heaterTimeConstant));
      s.heaterTemp = clamp(s.heaterTemp + gaussianRandom(0, 0.2), 25, equipment.heaterMaxTemp);
      s.bowlTemp += (s.heaterTemp - s.bowlTemp - 2) * dt * 0.1;
      s.bowlTemp = clamp(s.bowlTemp + gaussianRandom(0, 0.15), 25, 90);

      // === FLOW ===
      const maxFlow = feedTank.level > 10 ? loops.FIC.sp : feedTank.level > 5 ? loops.FIC.sp * 0.5 : 0;
      s.feedFlow += (maxFlow - s.feedFlow) * dt * 0.5;
      s.feedFlow = clamp(s.feedFlow * (1 + gaussianRandom(0, 0.02)), 0, equipment.maxFlow);

      // === CENTRIFUGE ===
      s.bowlSpeed += (loops.SIC.sp - s.bowlSpeed) * dt * 0.3;
      s.bowlSpeed = clamp(s.bowlSpeed + gaussianRandom(0, 5), equipment.minRPM, equipment.maxRPM);
      s.diffSpeed = tricanter.diffSpeedSetpoint + gaussianRandom(0, 0.3);

      const r = equipment.bowlDiameter / 2000;
      const w = s.bowlSpeed * 2 * Math.PI / 60;
      s.gForce = (w * w * r) / 9.81;

      // Interface
      const waterDensityAdj = feedProps.waterDensity + feedProps.salinity * 0.0007;
      s.interfaceRadius = calculateInterfaceRadius(tricanter.weirPlateRadius, tricanter.paringDiscRadius, waterDensityAdj, feedProps.oilDensity);
      s.interfaceQuality = calculateInterfaceQuality(s.interfaceRadius, tricanter.weirPlateRadius, tricanter.paringDiscRadius);
      s.pondDepth = tricanter.bowlRadius - tricanter.weirPlateRadius;

      // Efficiency - CHEMICAL EFFECTS INTEGRATION
      const pondDepthFactor = calculatePondDepthFactor(s.pondDepth);
      
      // === CHEMICAL EFFECTS ON SEPARATION ===
      // Demulsifier effect (Langmuir adsorption model)
      const demulDose = s.chemDemulDose || 0;
      const demulCoverage = chemicals.demulsifier.langmuirK * demulDose / (1 + chemicals.demulsifier.langmuirK * demulDose);
      const emulsionBreaking = demulCoverage * feedProps.demulsifierEff;
      
      // Flocculant effect on solids capture (Smoluchowski kinetics)
      const flocDose = s.chemFlocDose || 0;
      const flocEffect = Math.min(1.3, 1 + flocDose / 100 * chemicals.flocculant.bridgingFactor * 0.1);
      
      // Ferric chloride coagulant effect (Schulze-Hardy rule)
      const ferricDose = s.chemFerricDose || 0;
      const zetaPotential = s.chemZetaPotential || -25;
      const coagEffect = Math.max(0.8, 1 - Math.abs(zetaPotential) / 50); // Best at isoelectric point (ζ=0)
      
      const emulFactor = 1 - emulStab * 0.35 * (1 - emulsionBreaking);
      const tempFactor = 1 + (s.bowlTemp - 60) * 0.008;
      const flowFactor = Math.max(0.55, 1 - (s.feedFlow - 10) * 0.04);

      const viscRef = feedProps.oilViscosity * 0.001;
      const visc = viscRef * Math.exp(0.025 * (25 - s.bowlTemp) * 10);
      const g = s.gForce * 9.81;
      const oilD50m = feedProps.oilDropletD50 * 1e-6;
      const densityDiff = Math.abs(waterDensityAdj - feedProps.oilDensity);
      const oilSettle = (oilD50m ** 2 * densityDiff * g) / (18 * visc);
      const resTime = (Math.PI * r * r * 1.5) / Math.max(s.feedFlow / 3600, 0.001);
      const dist = r * 0.3;
      let baseOilEff = 100 / (1 + Math.exp(-2.5 * (oilSettle * resTime / dist - 1)));

      s.oilEff = clamp(baseOilEff * flowFactor * emulFactor * tempFactor * s.interfaceQuality * pondDepthFactor * coagEffect + gaussianRandom(0, 1), 0, 99.5);
      s.solidsEff = clamp(95 * flowFactor * tempFactor * Math.sqrt(pondDepthFactor) * flocEffect + gaussianRandom(0, 0.5), 0, 99.9);

      // Product quality
      s.cakeMoisture = calculateCakeMoisture({ diffSpeed: s.diffSpeed, solidsFraction: solidsFrac, solidsD50: feedProps.solidsD50, gForce: s.gForce, bowlTemp: s.bowlTemp });
      s.oilMoisture = calculateOilMoisture({ discRadius: tricanter.paringDiscRadius, interfaceRadius: s.interfaceRadius, gForce: s.gForce, bowlTemp: s.bowlTemp, emulsionBreaking, oilViscosity: feedProps.oilViscosity, emulsionStability: emulStab });
      s.scrollTorque = calculateScrollTorque({ solidsFraction: solidsFrac, feedFlow: s.feedFlow, diffSpeed: s.diffSpeed, cakeMoisture: s.cakeMoisture, gForce: s.gForce });
      s.scrollTorquePct = (s.scrollTorque / tricanter.torqueAlarm) * 100;

      // Centrifuge effluent quality (to DAF)
      const oilCarryover = s.feedFlow * oilFrac * (1 - s.oilEff / 100);
      const interfaceLoss = s.interfaceQuality < 0.7 ? (0.7 - s.interfaceQuality) * 0.4 * s.feedFlow * oilFrac : 0;
      const totalOilToWater = oilCarryover + interfaceLoss;
      const waterOutFlow = Math.max(0.1, s.feedFlow * waterFrac + totalOilToWater);
      
      s.centrifugeOiW = (totalOilToWater / waterOutFlow) * 1e6 * (feedProps.oilDensity / waterDensityAdj);
      s.centrifugeTSS = clamp(50 + (1 - s.solidsEff / 100) * 500 + gaussianRandom(0, 10), 10, 500);

      // Flow outputs from centrifuge
      s.oilOut = Math.max(0, s.feedFlow * oilFrac * (s.oilEff / 100));
      s.solidsOut = Math.max(0, s.feedFlow * solidsFrac * (s.solidsEff / 100));
      s.dafInfluentFlow = waterOutFlow;

      // === DAF SYSTEM ===
      if (daf.enabled && s.dafInfluentFlow > 0) {
        // Use chemicals state for DAF dosing
        const dafCoagDose = chemicals.ferric.enabled ? chemicals.ferric.actualDose : daf.coagulantDose;
        const dafFlocDose = chemicals.flocculant.enabled ? chemicals.flocculant.actualDose : daf.flocculantDose;
        
        const dafResult = calculateDAFEfficiency({
          influentOiW: s.centrifugeOiW,
          influentTSS: s.centrifugeTSS,
          saturatorPressure: daf.saturatorPressure,
          recycleRatio: daf.recycleRatio,
          hydraulicLoading: s.dafInfluentFlow / daf.surfaceArea,
          coagulantDose: dafCoagDose,
          flocculantDose: dafFlocDose,
          temperature: s.bowlTemp - 5, // Water cools slightly
          oilDropletD50: feedProps.oilDropletD50 * 0.3, // Smaller droplets after centrifuge
          retentionTime: daf.retentionTime,
        });

        s.dafOilRemoval = dafResult.oilRemovalEff;
        s.dafTSSRemoval = dafResult.tssRemovalEff;
        s.dafEffluentOiW = dafResult.effluentOiW;
        s.dafEffluentTSS = dafResult.effluentTSS;
        s.dafBubbleSize = dafResult.bubbleSize;
        s.dafFloatRate = dafResult.floatProduction * s.dafInfluentFlow; // kg/h
        
        s.finalTPH = s.dafEffluentOiW;
        s.waterOut = s.dafInfluentFlow * (1 - daf.recycleRatio);
      } else {
        // DAF bypassed
        s.dafOilRemoval = 0;
        s.dafTSSRemoval = 0;
        s.dafEffluentOiW = s.centrifugeOiW;
        s.dafEffluentTSS = s.centrifugeTSS;
        s.finalTPH = s.centrifugeOiW;
        s.waterOut = s.dafInfluentFlow;
      }

      // Vibration
      s.vibration = clamp((1.5 + (s.bowlSpeed / 5000) * 2) + gaussianRandom(0, 0.3), 0.5, 15);

      // ═══════════════════════════════════════════════════════════════════════
      // SITE POWER DEMAND CALCULATIONS
      // ═══════════════════════════════════════════════════════════════════════
      
      // Heater - electric immersion heater
      const mass = s.feedFlow * 1000 / 3600;
      s.heaterPower = clamp((mass * 4.186 * (s.heaterTemp - feedTank.temp)) / (equipment.heaterEfficiency / 100), 0, equipment.heaterCapacity);
      
      // Tricanter Main Motor - 45 kW, load varies with speed and throughput
      s.motorPower = equipment.tricanterMotor * (0.3 + 0.7 * Math.pow(s.bowlSpeed / equipment.maxRPM, 3)) * (0.5 + 0.5 * s.feedFlow / equipment.maxFlow);
      
      // Feed Pump - Seepex PCP, power proportional to flow
      const feedPumpLoad = s.feedFlow > 0 ? Math.max(0.3, s.feedFlow / equipment.feedPump.maxFlow) : 0;
      s.feedPumpPower = equipment.feedPump.motorPower * feedPumpLoad;
      
      // Oil Transfer Pump - runs when oil tank level changing
      s.oilPumpPower = s.oilOut > 0.5 ? equipment.oilTransferPump.motorPower * 0.7 : 0;
      
      // Water Transfer Pump - to evap ponds
      const waterPumpLoad = s.waterOut > 0 ? Math.max(0.4, s.waterOut / equipment.waterTransferPump.maxFlow) : 0;
      s.waterPumpPower = equipment.waterTransferPump.motorPower * waterPumpLoad;
      
      // Sludge Pump - intermittent for solids and DAF float
      s.sludgePumpPower = (s.solidsOut > 0.1 || (daf.enabled && proc.dafFloatRate > 0.5)) ? equipment.sludgePump.motorPower * 0.6 : 0;
      
      // Chemical Dosing Pumps - only count enabled pumps
      const activeChemPumps = Object.values(chemicals).filter(c => c.enabled && c.pumpRate > 0).length;
      s.chemPumpPower = activeChemPumps * equipment.chemicalPumps.powerPerPump;
      
      // DAF System - saturator pump, air compressor, skimmer
      s.dafPower = daf.enabled ? equipment.dafSystem.totalPower : 0;
      
      // ═══════════════════════════════════════════════════════════════════════
      // COMPRESSED AIR SYSTEM - BOGE S-91 with 2000L Receiver
      // ═══════════════════════════════════════════════════════════════════════
      
      // DAF Air Demand Calculation (Industry empirical method)
      // Typical saturator air consumption: 1.0-2.0 Nm³/h per m³/h recycle flow
      // Higher pressure = more air dissolved = higher consumption
      const dafRecycleFlow = daf.enabled ? s.dafInfluentFlow * daf.recycleRatio : 0; // m³/h
      
      // Air consumption factor based on saturator pressure (Nm³ air per m³ recycle water)
      // At 4 bar: ~1.0, at 5 bar: ~1.3, at 6 bar: ~1.6 Nm³/m³
      const airConsumptionFactor = 0.4 + 0.24 * daf.saturatorPressure; // Nm³ air / m³ recycle
      
      // Temperature effect - warmer water holds less air, needs more makeup
      const tempFactor = 1 + 0.01 * Math.max(0, (s.bowlTemp - 20));
      
      // Saturator efficiency loss (air that doesn't dissolve, vented)
      const saturatorLoss = 1.15; // 15% extra air for losses
      
      // Total DAF air consumption (Nm³/h -> m³/min FAD)
      const dafAirNm3h = dafRecycleFlow * airConsumptionFactor * tempFactor * saturatorLoss;
      const dafAirConsumption = dafAirNm3h / 60; // m³/min FAD
      s.dafAirDemand = dafAirConsumption;
      s.dafAirLpm = dafAirConsumption * 1000; // L/min for display
      
      // A/S ratio check (air to solids) - should be 0.015-0.04 kg air/kg solids
      const solidsLoad = s.dafInfluentFlow * (s.centrifugeTSS / 1e6) * 1000; // kg/h solids
      const airMass = dafAirNm3h * 1.2; // kg/h air (density 1.2 kg/m³ at STP)
      s.dafAirSolidsRatio = solidsLoad > 0 ? airMass / solidsLoad : 0;
      
      // Total site air demand (m³/min FAD)
      const instrumentAir = equipment.compressor.airDemand.instruments; // m³/min
      const toolsAir = s.feedFlow > 0 ? equipment.compressor.airDemand.pneumaticTools * 0.3 : 0; // intermittent
      const leakage = equipment.compressor.airDemand.leakage;
      const totalAirDemand = dafAirConsumption + instrumentAir + toolsAir + leakage;
      s.totalAirDemand = totalAirDemand;
      
      // Compressor load (% of FAD capacity)
      // BOGE S-91: 15.5 m³/min FAD @ 10 bar
      const compressorCapacity = equipment.compressor.fad; // m³/min
      const compressorLoad = clamp((totalAirDemand / compressorCapacity) * 100 + gaussianRandom(0, 2), equipment.compressor.loadMin, equipment.compressor.loadMax);
      s.compressorLoad = compressorLoad;
      
      // VSD power calculation - not linear! Approx: P = Prated × (0.2 + 0.8 × (Load/100)^0.9)
      // VSD saves significant power at part load
      const vsdFactor = 0.2 + 0.8 * Math.pow(compressorLoad / 100, 0.9);
      s.compressorPower = equipment.compressor.motorPower * vsdFactor;
      
      // Receiver pressure (2000L buffer)
      // Pressure drops when demand exceeds supply, builds when supply exceeds demand
      const supplyRate = compressorLoad / 100 * compressorCapacity; // m³/min produced
      const pressureBalance = (supplyRate - totalAirDemand) * 0.5; // simplified pressure dynamic
      s.receiverPressure = clamp(equipment.compressor.pressure + pressureBalance + gaussianRandom(0, 0.2), 6, 10.5);
      
      // Instrumentation & Controls - constant
      s.instrumentPower = equipment.instrumentation.totalPower;
      
      // Lighting - constant (could add day/night variation)
      s.lightingPower = equipment.lighting.totalPower;
      
      // HVAC - varies with ambient temperature (assume 35°C ambient typical)
      const ambientTemp = 35 + gaussianRandom(0, 2);
      const hvacLoad = clamp(0.5 + (ambientTemp - 25) * 0.03, 0.3, 1.0);
      s.hvacPower = equipment.hvac.totalPower * hvacLoad;
      
      // Miscellaneous continuous loads
      s.miscPower = equipment.misc.totalPower;
      
      // ═══════════════════════════════════════════════════════════════════════
      // POWER SUMMARY
      // ═══════════════════════════════════════════════════════════════════════
      s.powerProcess = s.heaterPower + s.motorPower + s.feedPumpPower + s.dafPower;
      s.powerPumps = s.oilPumpPower + s.waterPumpPower + s.sludgePumpPower + s.chemPumpPower;
      s.powerUtilities = s.compressorPower + s.instrumentPower + s.lightingPower + s.hvacPower + s.miscPower;
      s.totalPower = s.powerProcess + s.powerPumps + s.powerUtilities;

      // === pH CONTROL (Henderson-Hasselbalch) ===
      const acidRate = s.chemAcidRate || 0;
      const causticRate = s.chemCausticRate || 0;
      let pHShift = 0;
      if (acidRate > 0) {
        pHShift -= acidRate * chemicals.acid.bufferCapacity * 0.1;
      }
      if (causticRate > 0) {
        pHShift += causticRate * chemicals.caustic.bufferCapacity * 0.1;
      }
      s.pH = clamp(7.2 + pHShift + gaussianRandom(0, 0.1), 5.5, 9.0);
      
      // Antifoam effect on foam level
      const antifoamDose = s.chemAntifoamDose || 0;
      s.foamLevel = clamp(20 - antifoamDose * chemicals.antifoam.effectiveness / 100 * 2 + gaussianRandom(0, 1), 0, 50);
      
      // Scale inhibitor effect on LSI (Langelier Saturation Index)
      const scaleInhibDose = s.chemScaleDose || 0;
      s.lsi = (s.pH - 7.0) * 0.5 - scaleInhibDose * 0.08;
      s.scalingRisk = clamp(Math.max(0, s.lsi) * 40, 0, 100);
      
      // Turbidity affected by flocculation
      s.turbidity = clamp(5 + s.dafEffluentTSS * 0.5 * Math.max(0.5, 1 - flocEffect * 0.15) + gaussianRandom(0, 2), 2, 100);

      // ═══════════════════════════════════════════════════════════════════════
      // DWER L8332/2009/3 MONITORING PARAMETERS
      // ═══════════════════════════════════════════════════════════════════════
      
      // P1 - WWTP Outflow to Evaporation Ponds (Table 5)
      // TRH (Total Recoverable Hydrocarbons) - discharge limit 500 mg/L
      s.P1_pH = clamp(s.pH + gaussianRandom(0, 0.1), 6.0, 9.0);
      s.P1_TRH = clamp(s.dafEffluentOiW * 1.2 + gaussianRandom(0, 5), 5, 800); // TRH includes OiW + other hydrocarbons
      s.P1_COD = clamp(100 + s.dafEffluentOiW * 3 + s.dafEffluentTSS * 2 + gaussianRandom(0, 20), 50, 800);
      s.P1_BTEX = clamp(s.P1_TRH * 0.002 + gaussianRandom(0, 0.05), 0.01, 2.0); // BTEX ~0.2% of TRH
      s.P1_sulphate = clamp(350 + feedProps.salinity * 0.01 + gaussianRandom(0, 30), 100, 1200);
      
      // P2 - Treated Wastewater for Dust Suppression (stricter limits)
      // This is from holding tanks after additional settling/polishing
      s.P2_pH = clamp(s.P1_pH + gaussianRandom(0, 0.05), 6.0, 9.0);
      s.P2_TRH = clamp(s.P1_TRH * 0.05 + gaussianRandom(0, 1), 0.5, 50); // Further treatment reduces TRH significantly
      s.P2_TDS = clamp(feedProps.salinity * 0.08 + 500 + gaussianRandom(0, 100), 1000, 8000);

      return s;
    });

    // Update tanks
    if (proc.feedFlow > 0) {
      setFeedTank(prev => ({ ...prev, level: Math.max(0, prev.level - (proc.feedFlow * dt / 3600) / prev.volume * 100) }));
      setOilTank(prev => {
        const newLevel = prev.level + (proc.oilOut * dt / 3600) / prev.volume * 100;
        const quality = proc.oilMoisture < 8 ? 'Good' : proc.oilMoisture < 12 ? 'Marginal' : 'Poor';
        return { ...prev, level: Math.min(100, newLevel), quality };
      });
      if (daf.enabled) {
        setFloatTank(prev => ({ ...prev, level: Math.min(100, prev.level + (proc.dafFloatRate * dt / 3600) / prev.volume * 100) }));
      }
      
      // Update active evaporation pond with discharge water
      const waterDischargeM3 = proc.waterOut * dt / 3600;
      setEvapPonds(prev => prev.map(pond => {
        if (pond.id === activeDischarge) {
          const volumeAdded = waterDischargeM3; // m³
          const newLevel = Math.min(100, pond.level + (volumeAdded / pond.capacity) * 100);
          const evapRate = 0.008 * (pond.temp / 30) * dt / 3600; // ~8mm/day evaporation adjusted for temp
          const evapLoss = (evapRate / 1000) * pond.capacity * (pond.level / 100); // m³ evaporated
          return {
            ...pond,
            level: Math.max(0, newLevel - (evapLoss / pond.capacity) * 100),
            totalReceived: pond.totalReceived + volumeAdded,
            currentFlow: proc.waterOut,
            freeboard: Math.max(0, 1500 - (newLevel / 100) * 1500), // mm freeboard
          };
        }
        // Other ponds just evaporate
        const evapRate = 0.008 * (pond.temp / 30) * dt / 3600;
        const evapLoss = (evapRate / 1000) * pond.capacity * (pond.level / 100);
        return {
          ...pond,
          level: Math.max(0, pond.level - (evapLoss / pond.capacity) * 100),
          currentFlow: 0,
        };
      }));
      
      setPond(prev => {
        const newLevel = prev.level + (proc.waterOut * dt / 3600) / prev.volume * 100;
        return { ...prev, level: Math.min(100, newLevel), tph: proc.finalTPH * 0.1 + prev.tph * 0.9, overflow: newLevel > 95 };
      });

      setTotals(prev => ({
        feed: prev.feed + proc.feedFlow * dt / 3600,
        water: prev.water + proc.waterOut * dt / 3600,
        oil: prev.oil + proc.oilOut * dt / 3600,
        solids: prev.solids + proc.solidsOut * dt / 3600,
        float: prev.float + proc.dafFloatRate * dt / 3600,
        energy: prev.energy + proc.totalPower * dt / 3600,
        runTime: prev.runTime + dt,
      }));

      // ═══════════════════════════════════════════════════════════════════════
      // UPDATE CHEMICAL STATE with calculated values
      // ═══════════════════════════════════════════════════════════════════════
      setChemicals(prev => {
        const feedFlowLph = proc.feedFlow * 1000;
        const hourlyUsage = dt / 3600; // fraction of hour
        
        // Calculate pump rates and costs
        const demulPumpRate = (proc.chemDemulDose || 0) / 1e6 * feedFlowLph;
        const flocPumpRate = (proc.chemFlocDose || 0) / 1e6 * feedFlowLph;
        const ferricPumpRate = (proc.chemFerricDose || 0) / 1e6 * feedFlowLph;
        const acidPumpRate = (proc.chemAcidRate || 0) / 1000 * proc.feedFlow; // mL/m³ to L/h
        const causticPumpRate = (proc.chemCausticRate || 0) / 1000 * proc.feedFlow;
        const scalePumpRate = (proc.chemScaleDose || 0) / 1e6 * feedFlowLph;
        const antifoamPumpRate = (proc.chemAntifoamDose || 0) / 1e6 * feedFlowLph;
        
        return {
          ...prev,
          demulsifier: {
            ...prev.demulsifier,
            actualDose: proc.chemDemulDose || 0,
            pumpRate: demulPumpRate,
            inventory: Math.max(0, prev.demulsifier.inventory - demulPumpRate * hourlyUsage),
            sessionCost: prev.demulsifier.sessionCost + demulPumpRate * hourlyUsage * prev.demulsifier.unitCost,
          },
          flocculant: {
            ...prev.flocculant,
            actualDose: proc.chemFlocDose || 0,
            pumpRate: flocPumpRate,
            flocSizeMult: 1 + (proc.chemFlocDose || 0) / 100 * 0.5,
            effectiveness: clamp(80 + (proc.chemFlocDose || 0) * 0.2, 60, 98),
            inventory: Math.max(0, prev.flocculant.inventory - flocPumpRate * hourlyUsage),
            sessionCost: prev.flocculant.sessionCost + flocPumpRate * hourlyUsage * prev.flocculant.unitCost,
          },
          ferric: {
            ...prev.ferric,
            actualDose: proc.chemFerricDose || 0,
            pumpRate: ferricPumpRate,
            zetaPotential: proc.chemZetaPotential || -25,
            effectiveness: clamp(75 + (50 - Math.abs(proc.chemZetaPotential || -25)) * 0.5, 50, 99),
            inventory: Math.max(0, prev.ferric.inventory - ferricPumpRate * hourlyUsage),
            sessionCost: prev.ferric.sessionCost + ferricPumpRate * hourlyUsage * prev.ferric.unitCost,
          },
          acid: {
            ...prev.acid,
            doseRate: proc.chemAcidRate || 0,
            pumpRate: acidPumpRate,
            currentPH: proc.pH || 7.2,
            inventory: Math.max(0, prev.acid.inventory - acidPumpRate * hourlyUsage),
            sessionCost: prev.acid.sessionCost + acidPumpRate * hourlyUsage * prev.acid.unitCost,
          },
          caustic: {
            ...prev.caustic,
            doseRate: proc.chemCausticRate || 0,
            pumpRate: causticPumpRate,
            currentPH: proc.pH || 7.2,
            inventory: Math.max(0, prev.caustic.inventory - causticPumpRate * hourlyUsage),
            sessionCost: prev.caustic.sessionCost + causticPumpRate * hourlyUsage * prev.caustic.unitCost,
          },
          scaleInhibitor: {
            ...prev.scaleInhibitor,
            actualDose: proc.chemScaleDose || 0,
            pumpRate: scalePumpRate,
            lsi: proc.lsi || 0,
            inventory: Math.max(0, prev.scaleInhibitor.inventory - scalePumpRate * hourlyUsage),
            sessionCost: prev.scaleInhibitor.sessionCost + scalePumpRate * hourlyUsage * prev.scaleInhibitor.unitCost,
          },
          antifoam: {
            ...prev.antifoam,
            actualDose: proc.chemAntifoamDose || 0,
            pumpRate: antifoamPumpRate,
            foamLevel: proc.foamLevel || 10,
            inventory: Math.max(0, prev.antifoam.inventory - antifoamPumpRate * hourlyUsage),
            sessionCost: prev.antifoam.sessionCost + antifoamPumpRate * hourlyUsage * prev.antifoam.unitCost,
          },
        };
      });
    }

    // Trends
    setTrendData(prev => [...prev.slice(-299), {
      time: simTime, oilEff: proc.oilEff, centrifugeOiW: proc.centrifugeOiW,
      dafEffluent: proc.dafEffluentOiW, finalTPH: proc.finalTPH,
      scrollTorque: proc.scrollTorque, cakeMoisture: proc.cakeMoisture,
    }]);

    // Alarms
    const newAlarms = [];
    if (proc.oilEff < targets.oilEff) newAlarms.push({ tag: 'LAL-OIL', desc: 'Oil Recovery Below Guarantee' });
    if (proc.finalTPH > targets.dafEffluent * 2) newAlarms.push({ tag: 'HAH-TPH', desc: 'Final TPH High' });
    if (proc.cakeMoisture > targets.cakeMoisture) newAlarms.push({ tag: 'HAH-CAKE', desc: 'Cake Moisture High' });
    if (proc.scrollTorque > tricanter.torqueAlarm) newAlarms.push({ tag: 'HAH-TORQ', desc: 'Scroll Torque High' });
    // Chemical inventory alarms
    if (chemicals.demulsifier.inventory < 100) newAlarms.push({ tag: 'LAL-CHEM1', desc: 'Demulsifier Low' });
    if (chemicals.flocculant.inventory < 50) newAlarms.push({ tag: 'LAL-CHEM2', desc: 'Flocculant Low' });
    if (chemicals.ferric.inventory < 200) newAlarms.push({ tag: 'LAL-CHEM3', desc: 'Ferric Chloride Low' });
    setAlarms(newAlarms);

    // Trips
    if (proc.scrollTorque > tricanter.torqueTrip) {
      setIsRunning(false);
      addEvent('TRIP', `Scroll torque trip: ${proc.scrollTorque.toFixed(0)} Nm`);
    }
    if (feedTank.level <= 0 && isBatchMode) {
      setIsRunning(false);
      addEvent('BATCH', 'Complete - tank empty');
    }

    animRef.current = requestAnimationFrame(tick);
  }, [simSpeed, loops, proc, tricanter, daf, feedProps, equipment, feedTank, isBatchMode, batchPhase, selectedFeedstock, addEvent, simTime, targets, chemicals]);

  useEffect(() => {
    if (isRunning) {
      lastUpdate.current = Date.now();
      animRef.current = requestAnimationFrame(tick);
    } else {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    }
    return () => { if (animRef.current) cancelAnimationFrame(animRef.current); };
  }, [isRunning, tick]);

  const handleReset = () => {
    setIsRunning(false);
    setSimTime(0);
    setTotals({ feed: 0, water: 0, oil: 0, solids: 0, float: 0, energy: 0, runTime: 0 });
    setFeedTank({ level: 75, volume: 55, temp: 28 });
    setOilTank({ level: 15, volume: 55, quality: 'Good' });
    setFloatTank({ level: 5, volume: 10 });
    setPond({ level: 45, volume: 8000, tph: 50, overflow: false });
    setBatchPhase(0);
    setBatchProgress(0);
    setTrendData([]);
    setReportEvents([]);
    setTricanter(INITIAL_TRICANTER);
    setDaf(INITIAL_DAF);
    setChemicals(INITIAL_CHEMICALS);
    setEvapPonds([
      { id: 'EP-01', capacity: 1850, level: 25, freeboard: 1200, temp: 32, totalReceived: 0, currentFlow: 0 },
      { id: 'EP-02', capacity: 2600, level: 15, freeboard: 1200, temp: 31, totalReceived: 0, currentFlow: 0 },
      { id: 'EP-03', capacity: 1850, level: 10, freeboard: 1200, temp: 33, totalReceived: 0, currentFlow: 0 },
      { id: 'EP-04', capacity: 5800, level: 5, freeboard: 1500, temp: 30, totalReceived: 0, currentFlow: 0 },
    ]);
    setActiveDischarge('EP-01');
  };

  const startBatch = () => {
    setIsBatchMode(true);
    setBatchPhase(0);
    setBatchProgress(0);
    setIsRunning(true);
    addEvent('BATCH', `Started - ${feedTank.level.toFixed(0)}% level`);
  };

  const guaranteesMet = proc.oilEff >= targets.oilEff && proc.finalTPH <= targets.dafEffluent && proc.cakeMoisture <= targets.cakeMoisture;
  
  // DWER Licence compliance check
  const dwerCompliant = proc.P1_TRH <= targets.P1_TRH && proc.P2_TRH <= targets.P2_TRH && 
                        proc.P1_COD <= targets.P1_COD && proc.P1_pH >= targets.pH_min && 
                        proc.P1_pH <= targets.pH_max;

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════

  return (
    <div className="min-h-screen bg-slate-900 text-white text-sm">
      {/* Header */}
      <div className="bg-slate-800 border-b border-slate-700 px-4 py-2">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-cyan-400">Karratha WTP v17</h1>
            <p className="text-xs text-slate-400">Tricanter + MAK Water DAF | DWER L8332/2009/3</p>
          </div>
          <div className="flex items-center gap-2">
            <div className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${guaranteesMet ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
              {guaranteesMet ? <CheckCircle className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
              {guaranteesMet ? 'PASS' : 'FAIL'}
            </div>
            <div className={`flex items-center gap-1 px-2 py-1 rounded text-xs ${dwerCompliant ? 'bg-emerald-500/20 text-emerald-400' : 'bg-orange-500/20 text-orange-400'}`}>
              <Shield className="w-3 h-3" />
              {dwerCompliant ? 'DWER OK' : 'DWER!'}
            </div>
            {alarms.length > 0 && <div className="flex items-center gap-1 px-2 py-1 bg-red-500/20 text-red-400 rounded text-xs"><AlertTriangle className="w-3 h-3" />{alarms.length}</div>}
            <div className="flex items-center gap-1 px-2 py-1 bg-slate-700 rounded text-xs"><Clock className="w-3 h-3" />{formatTime(simTime)}</div>
            <select value={simSpeed} onChange={e => setSimSpeed(Number(e.target.value))} className="bg-slate-700 rounded px-1 py-1 text-xs">
              <option value={1}>1×</option><option value={10}>10×</option><option value={50}>50×</option>
            </select>
            <button onClick={() => setIsRunning(!isRunning)} className={`px-3 py-1 rounded text-xs font-medium ${isRunning ? 'bg-yellow-500 text-black' : 'bg-green-500'}`}>
              {isRunning ? 'Pause' : 'Start'}
            </button>
            <button onClick={handleReset} className="p-1 bg-slate-700 rounded"><RotateCcw className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="flex gap-1 mt-2">
          {['process', 'tricanter', 'daf', 'chemicals', 'power', 'balance', 'compliance', 'config', 'trends', 'reports'].map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} className={`px-3 py-1 rounded-t text-xs ${activeTab === tab ? 'bg-slate-900 text-cyan-400' : 'bg-slate-700 text-slate-400'}`}>
              {tab === 'compliance' ? '⚖️ DWER' : tab === 'balance' ? '📊 BALANCE' : tab === 'config' ? '⚙️ CONFIG' : tab === 'chemicals' ? '🧪 CHEM' : tab === 'power' ? '⚡ POWER' : tab.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="p-3">
        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* PROCESS TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'process' && (
          <div className="space-y-4">
            {/* Process Flow Diagram - LARGE */}
            <div className="bg-slate-800 rounded-lg p-6 border border-slate-700">
              <h3 className="text-sm font-medium text-slate-400 mb-4">Process Flow Diagram</h3>
              
              {/* Main Process Line */}
              <div className="flex items-center justify-between gap-6">
                
                {/* Feed Tank */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-2">TK-001 Feed Tank</div>
                  <div className="relative w-24 h-36 bg-slate-700 rounded-lg border-2 border-slate-500 shadow-lg">
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-amber-700 to-amber-500 rounded-b-lg transition-all duration-500" style={{ height: `${feedTank.level}%` }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-bold text-white drop-shadow-lg">{feedTank.level.toFixed(0)}%</span>
                      <span className="text-xs text-slate-300">{(feedTank.level * feedTank.volume / 100).toFixed(1)} m³</span>
                    </div>
                    {/* Level indicator marks */}
                    <div className="absolute right-1 top-2 bottom-2 w-1 bg-slate-600 rounded">
                      <div className="absolute top-0 w-full h-px bg-red-500" />
                      <div className="absolute top-1/4 w-full h-px bg-yellow-500" />
                      <div className="absolute top-3/4 w-full h-px bg-yellow-500" />
                    </div>
                  </div>
                  <div className="text-xs text-orange-400 mt-2">Temp: {feedTank.temp}°C</div>
                  <div className="text-xs text-slate-500">55 kL capacity</div>
                </div>

                {/* Arrow + Flow */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-cyan-400 mb-1">{proc.feedFlow.toFixed(1)} m³/h</div>
                  <div className="w-16 h-2 bg-gradient-to-r from-amber-500 to-orange-500 rounded-full relative">
                    <ArrowRight className="w-5 h-5 text-white absolute -right-2 -top-1.5" />
                  </div>
                </div>

                {/* Heater */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-2">E-001 Heater</div>
                  <div className="relative w-20 h-20 bg-gradient-to-br from-orange-500 via-red-500 to-orange-600 rounded-full border-4 border-orange-400 shadow-lg shadow-orange-500/30 flex items-center justify-center">
                    <Thermometer className="w-8 h-8 text-white" />
                    {isRunning && <div className="absolute inset-0 rounded-full border-4 border-yellow-400/50 animate-pulse" />}
                  </div>
                  <div className="text-lg font-bold text-orange-400 mt-2">{proc.heaterTemp.toFixed(0)}°C</div>
                  <div className="text-xs text-slate-500">SP: {loops.TIC.sp}°C</div>
                </div>

                {/* Arrow */}
                <div className="flex flex-col items-center">
                  <div className="w-12 h-2 bg-gradient-to-r from-orange-500 to-purple-500 rounded-full relative">
                    <ArrowRight className="w-5 h-5 text-white absolute -right-2 -top-1.5" />
                  </div>
                </div>

                {/* Centrifuge */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-2">DC-001 Tricanter</div>
                  <div className="relative w-36 h-24 bg-gradient-to-r from-slate-600 via-purple-600 to-slate-600 rounded-full border-4 border-purple-400 shadow-lg shadow-purple-500/30 flex items-center justify-center">
                    <div className="text-center">
                      <div className="text-sm font-bold text-white">{proc.bowlSpeed.toFixed(0)} RPM</div>
                      <div className="text-xs text-purple-200">{proc.gForce.toFixed(0)} G</div>
                      <div className="text-xs text-purple-300">τ: {proc.scrollTorque.toFixed(0)} Nm</div>
                    </div>
                    {isRunning && <div className="absolute inset-0 rounded-full border-4 border-purple-300/30 animate-spin" style={{animationDuration: '3s'}} />}
                  </div>
                  <div className="text-sm text-purple-400 mt-2">Outlet: {proc.centrifugeOiW.toFixed(0)} ppm OiW</div>
                </div>

                {/* Three-way split */}
                <div className="flex flex-col items-center gap-3">
                  {/* Oil output */}
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-1.5 bg-amber-500 rounded" />
                    <ArrowRight className="w-4 h-4 text-amber-500" />
                    <span className="text-xs text-amber-400 w-16">{proc.oilOut.toFixed(2)} m³/h</span>
                  </div>
                  {/* Water to DAF */}
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-1.5 bg-blue-500 rounded" />
                    <ArrowRight className="w-4 h-4 text-blue-500" />
                    <span className="text-xs text-blue-400 w-16">{proc.dafInfluentFlow.toFixed(1)} m³/h</span>
                  </div>
                  {/* Solids output */}
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-1.5 bg-slate-500 rounded" />
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                    <span className="text-xs text-slate-400 w-16">{proc.solidsOut.toFixed(2)} m³/h</span>
                  </div>
                </div>

                {/* DAF */}
                <div className={`flex flex-col items-center transition-opacity ${!daf.enabled && 'opacity-30'}`}>
                  <div className="text-xs text-slate-400 mb-2">DAF-001 Flotation</div>
                  <div className="relative w-32 h-24 bg-gradient-to-t from-blue-900 via-blue-700 to-cyan-500 rounded-lg border-4 border-cyan-400 shadow-lg shadow-cyan-500/30 overflow-hidden">
                    {/* Bubbles */}
                    {daf.enabled && isRunning && [...Array(12)].map((_, i) => (
                      <div key={i} className="absolute w-1.5 h-1.5 bg-white/40 rounded-full animate-bounce" style={{
                        left: `${15 + Math.random() * 70}%`,
                        bottom: `${10 + Math.random() * 50}%`,
                        animationDelay: `${Math.random() * 2}s`,
                        animationDuration: `${1 + Math.random()}s`,
                      }} />
                    ))}
                    {/* Float layer */}
                    <div className="absolute top-0 left-0 right-0 h-5 bg-gradient-to-b from-orange-500/80 to-transparent" />
                    {/* Center display */}
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <Wind className="w-6 h-6 text-white/40" />
                      <div className="text-sm font-bold text-white">{daf.enabled ? `${proc.dafOilRemoval.toFixed(0)}%` : 'OFF'}</div>
                    </div>
                  </div>
                  <div className={`text-sm font-bold mt-2 ${proc.dafEffluentOiW <= targets.dafEffluent ? 'text-green-400' : 'text-cyan-400'}`}>
                    {proc.dafEffluentOiW.toFixed(0)} ppm
                  </div>
                  <div className="text-xs text-slate-500">Target: ≤{targets.dafEffluent}</div>
                </div>

                {/* Arrow to Evap Pond */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-blue-400 mb-1">{proc.waterOut.toFixed(1)} m³/h</div>
                  <div className="w-12 h-2 bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full relative">
                    <ArrowRight className="w-5 h-5 text-white absolute -right-2 -top-1.5" />
                  </div>
                </div>

                {/* Evaporation Pond Discharge */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-1">Discharge to:</div>
                  <select 
                    value={activeDischarge} 
                    onChange={e => setActiveDischarge(e.target.value)}
                    className="bg-slate-700 text-cyan-400 text-xs px-2 py-1 rounded border border-cyan-500 mb-2"
                  >
                    {evapPonds.map(p => (
                      <option key={p.id} value={p.id}>{p.id} ({p.level.toFixed(0)}%)</option>
                    ))}
                  </select>
                  {(() => {
                    const activePond = evapPonds.find(p => p.id === activeDischarge);
                    return activePond ? (
                      <div className="relative w-36 h-24 bg-slate-700 rounded-lg border-2 border-cyan-500 shadow-lg overflow-hidden">
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-cyan-800 to-cyan-500 transition-all duration-500" style={{ height: `${activePond.level}%` }} />
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-lg font-bold text-white drop-shadow">{activePond.level.toFixed(1)}%</span>
                          <span className="text-xs text-cyan-200">{(activePond.level * activePond.capacity / 100).toFixed(0)} m³</span>
                        </div>
                        {activePond.level > 90 && <div className="absolute top-0 left-0 right-0 h-2 bg-red-500 animate-pulse" />}
                      </div>
                    ) : null;
                  })()}
                  {(() => {
                    const activePond = evapPonds.find(p => p.id === activeDischarge);
                    return activePond ? (
                      <div className="text-xs text-slate-500 mt-1 text-center">
                        <div>{activePond.capacity} m³ capacity</div>
                        <div className="text-cyan-400">Total: {activePond.totalReceived.toFixed(1)} m³</div>
                      </div>
                    ) : null;
                  })()}
                </div>
              </div>

              {/* Evaporation Ponds Status Row */}
              <div className="mt-4 p-3 bg-slate-800 rounded-lg border border-slate-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium text-cyan-400">🏊 Evaporation Ponds (DWER L8332/2009/3)</span>
                  <span className="text-xs text-slate-400">HDPE Lined | Class II</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {evapPonds.map(pond => (
                    <div 
                      key={pond.id} 
                      onClick={() => setActiveDischarge(pond.id)}
                      className={`p-2 rounded cursor-pointer transition-all ${
                        pond.id === activeDischarge 
                          ? 'bg-cyan-600/30 border border-cyan-500' 
                          : 'bg-slate-700 border border-slate-600 hover:border-slate-500'
                      }`}
                    >
                      <div className="flex justify-between items-center mb-1">
                        <span className={`text-xs font-bold ${pond.id === activeDischarge ? 'text-cyan-400' : 'text-slate-300'}`}>{pond.id}</span>
                        {pond.currentFlow > 0 && <span className="text-xs text-green-400 animate-pulse">●</span>}
                      </div>
                      <div className="h-2 bg-slate-600 rounded-full overflow-hidden mb-1">
                        <div 
                          className={`h-full transition-all ${pond.level > 90 ? 'bg-red-500' : pond.level > 70 ? 'bg-yellow-500' : 'bg-cyan-500'}`} 
                          style={{ width: `${pond.level}%` }} 
                        />
                      </div>
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-400">{pond.level.toFixed(0)}%</span>
                        <span className="text-slate-500">{pond.capacity}m³</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        Recv: {pond.totalReceived.toFixed(1)} m³
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Secondary Equipment Row */}
              <div className="flex justify-around mt-8 pt-4 border-t border-slate-700">
                {/* Oil Tank */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-2">TK-002 Recovered Oil</div>
                  <div className="relative w-24 h-32 bg-slate-700 rounded-lg border-2 border-amber-500 shadow-lg">
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-amber-700 to-amber-400 rounded-b-lg transition-all duration-500" style={{ height: `${oilTank.level}%` }} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-bold text-white drop-shadow">{oilTank.level.toFixed(0)}%</span>
                      <span className="text-xs text-amber-200">{(oilTank.level * oilTank.volume / 100).toFixed(1)} m³</span>
                    </div>
                  </div>
                  <div className={`text-sm font-medium mt-2 ${oilTank.quality === 'Good' ? 'text-green-400' : oilTank.quality === 'Marginal' ? 'text-yellow-400' : 'text-red-400'}`}>
                    Quality: {oilTank.quality}
                  </div>
                  <div className="text-xs text-slate-500">Moisture: {proc.oilMoisture.toFixed(1)}%</div>
                </div>

                {/* Float Tank (DAF) */}
                {daf.enabled && (
                  <div className="flex flex-col items-center">
                    <div className="text-xs text-slate-400 mb-2">TK-003 DAF Float</div>
                    <div className="relative w-20 h-28 bg-slate-700 rounded-lg border-2 border-orange-500 shadow-lg">
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-orange-700 to-orange-400 rounded-b-lg transition-all duration-500" style={{ height: `${floatTank.level}%` }} />
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-lg font-bold text-white drop-shadow">{floatTank.level.toFixed(0)}%</span>
                      </div>
                    </div>
                    <div className="text-xs text-orange-400 mt-2">{proc.dafFloatRate.toFixed(1)} kg/h</div>
                    <div className="text-xs text-slate-500">10 kL capacity</div>
                  </div>
                )}

                {/* Solids Bin */}
                <div className="flex flex-col items-center">
                  <div className="text-xs text-slate-400 mb-2">Solids Discharge</div>
                  <div className="w-24 h-20 bg-slate-600 rounded-b-lg border-2 border-slate-500 flex items-center justify-center">
                    <div className="text-center">
                      <div className="text-sm font-bold text-slate-300">{proc.solidsOut.toFixed(2)}</div>
                      <div className="text-xs text-slate-400">m³/h</div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 mt-2">Cake: {proc.cakeMoisture.toFixed(0)}% moisture</div>
                </div>
              </div>
            </div>

            {/* KPIs Row */}
            <div className="grid grid-cols-5 gap-3">
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="text-xs text-slate-400">Oil Recovery</div>
                <div className={`text-2xl font-bold ${proc.oilEff >= targets.oilEff ? 'text-green-400' : 'text-red-400'}`}>{proc.oilEff.toFixed(1)}%</div>
                <div className="text-xs text-slate-500">Target: ≥{targets.oilEff}%</div>
              </div>
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="text-xs text-slate-400">Centrifuge OiW</div>
                <div className="text-2xl font-bold text-purple-400">{proc.centrifugeOiW.toFixed(0)}</div>
                <div className="text-xs text-slate-500">mg/L → DAF</div>
              </div>
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="text-xs text-slate-400">DAF Effluent</div>
                <div className={`text-2xl font-bold ${proc.dafEffluentOiW <= targets.dafEffluent ? 'text-green-400' : 'text-yellow-400'}`}>{proc.dafEffluentOiW.toFixed(0)}</div>
                <div className="text-xs text-slate-500">Target: ≤{targets.dafEffluent} mg/L</div>
              </div>
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="text-xs text-slate-400">Cake Moisture</div>
                <div className={`text-2xl font-bold ${proc.cakeMoisture <= targets.cakeMoisture ? 'text-green-400' : 'text-red-400'}`}>{proc.cakeMoisture.toFixed(1)}%</div>
                <div className="text-xs text-slate-500">Limit: ≤{targets.cakeMoisture}%</div>
              </div>
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="text-xs text-slate-400">Oil Moisture</div>
                <div className={`text-2xl font-bold ${proc.oilMoisture <= targets.oilMoisture ? 'text-green-400' : 'text-yellow-400'}`}>{proc.oilMoisture.toFixed(1)}%</div>
                <div className="text-xs text-slate-500">Target: ≤{targets.oilMoisture}%</div>
              </div>
            </div>

            {/* Controls Row - 3 columns, NO DAF controls here */}
            <div className="grid grid-cols-3 gap-4">
              {/* Feedstock Selection */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <div className="text-sm font-medium text-slate-400 mb-3">Feedstock Type</div>
                <div className="space-y-1">
                  {Object.entries(FEEDSTOCK_TYPES).map(([k, v]) => (
                    <button key={k} onClick={() => applyFeedstock(k)} className={`w-full p-2 rounded text-xs text-left transition-colors ${selectedFeedstock === k ? 'bg-cyan-600 border-cyan-500' : 'bg-slate-700 hover:bg-slate-600 border-slate-600'} border`}>
                      <div className="font-medium">{v.name}</div>
                      <div className="text-slate-400">O:{(v.oil*100).toFixed(0)}% W:{(v.water*100).toFixed(0)}% S:{(v.solids*100).toFixed(0)}%</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Process Setpoints */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <div className="text-sm font-medium text-slate-400 mb-3">Process Setpoints</div>
                <div className="space-y-4">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-amber-400 flex items-center gap-1"><Thermometer className="w-3 h-3" /> Feed Tank Temp</span>
                      <span className="text-white">{feedTank.temp}°C</span>
                    </div>
                    <input type="range" min={15} max={50} value={feedTank.temp} onChange={e => setFeedTank(p => ({...p, temp: Number(e.target.value)}))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-amber-500" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-orange-400 flex items-center gap-1"><Thermometer className="w-3 h-3" /> Heater Setpoint</span>
                      <span className="text-white">{loops.TIC.sp}°C</span>
                    </div>
                    <input type="range" min={40} max={95} value={loops.TIC.sp} onChange={e => setLoops(p => ({...p, TIC: {...p.TIC, sp: Number(e.target.value)}}))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-orange-500" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-blue-400 flex items-center gap-1"><Droplets className="w-3 h-3" /> Feed Flow</span>
                      <span className="text-white">{loops.FIC.sp} m³/h</span>
                    </div>
                    <input type="range" min={5} max={25} value={loops.FIC.sp} onChange={e => setLoops(p => ({...p, FIC: {...p.FIC, sp: Number(e.target.value)}}))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-purple-400 flex items-center gap-1"><Gauge className="w-3 h-3" /> Bowl Speed</span>
                      <span className="text-white">{loops.SIC.sp} RPM</span>
                    </div>
                    <input type="range" min={2200} max={3600} step={50} value={loops.SIC.sp} onChange={e => setLoops(p => ({...p, SIC: {...p.SIC, sp: Number(e.target.value)}}))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500" />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-green-400 flex items-center gap-1"><Beaker className="w-3 h-3" /> Demulsifier</span>
                      <span className="text-white">{feedProps.demulsifierDose} ppm</span>
                    </div>
                    <input type="range" min={0} max={200} value={feedProps.demulsifierDose} onChange={e => setFeedProps(p => ({...p, demulsifierDose: Number(e.target.value)}))} className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-green-500" />
                  </div>
                </div>
              </div>

              {/* Batch Control */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <div className="flex justify-between items-center mb-3">
                  <span className="text-sm font-medium text-slate-400">Batch Mode</span>
                  <button onClick={() => setIsBatchMode(!isBatchMode)} className={`px-3 py-1 rounded text-xs font-medium ${isBatchMode ? 'bg-cyan-500 text-white' : 'bg-slate-600 text-slate-400'}`}>
                    {isBatchMode ? 'ACTIVE' : 'OFF'}
                  </button>
                </div>
                {isBatchMode ? (
                  <div className="space-y-3">
                    <div className="p-3 bg-cyan-500/20 rounded border border-cyan-500">
                      <div className="text-lg font-bold text-cyan-400">{BATCH_PHASES[batchPhase].name}</div>
                      <div className="text-xs text-slate-400 mt-1">Phase {batchPhase + 1} of {BATCH_PHASES.length}</div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-400">Phase Progress</span>
                        <span>{((batchProgress / BATCH_PHASES[batchPhase].duration) * 100).toFixed(0)}%</span>
                      </div>
                      <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
                        <div className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all" style={{ width: `${(batchProgress / BATCH_PHASES[batchPhase].duration) * 100}%` }} />
                      </div>
                    </div>
                    <div className="text-xs text-slate-500">
                      <div>Feed remaining: {feedTank.level.toFixed(0)}%</div>
                      <div>Time: {formatTime(batchProgress)} / {formatTime(BATCH_PHASES[batchPhase].duration)}</div>
                    </div>
                    <button onClick={() => { setIsBatchMode(false); setBatchPhase(0); setBatchProgress(0); }} className="w-full py-2 bg-red-600 hover:bg-red-500 rounded text-xs font-medium">
                      End Batch
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="text-xs text-slate-400">
                      <p>Batch mode processes feed through 5 phases:</p>
                      <ol className="list-decimal list-inside mt-2 space-y-1">
                        {BATCH_PHASES.map((p, i) => (
                          <li key={i} className="text-slate-500">{p.name}</li>
                        ))}
                      </ol>
                    </div>
                    <div className="p-2 bg-slate-700 rounded text-xs">
                      <div className="flex justify-between"><span>Feed Tank Level:</span><span className="font-bold">{feedTank.level.toFixed(0)}%</span></div>
                      <div className="flex justify-between"><span>Volume:</span><span>{(feedTank.level * feedTank.volume / 100).toFixed(1)} m³</span></div>
                    </div>
                    <button onClick={startBatch} disabled={isRunning || feedTank.level < 20} className="w-full py-3 bg-cyan-600 hover:bg-cyan-500 disabled:bg-slate-700 disabled:text-slate-500 rounded text-sm font-medium transition-colors">
                      {feedTank.level < 20 ? 'Low Tank Level' : 'Start Batch Processing'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Totals Row */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <div className="text-sm font-medium text-slate-400 mb-3">Run Totals</div>
              <div className="grid grid-cols-8 gap-4 text-center">
                <div>
                  <div className="text-xs text-slate-500">Run Time</div>
                  <div className="text-lg font-mono font-bold text-white">{formatTime(totals.runTime)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Feed</div>
                  <div className="text-lg font-bold text-blue-400">{totals.feed.toFixed(1)} m³</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Oil Recovered</div>
                  <div className="text-lg font-bold text-amber-400">{totals.oil.toFixed(2)} m³</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Water</div>
                  <div className="text-lg font-bold text-blue-400">{totals.water.toFixed(1)} m³</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Solids</div>
                  <div className="text-lg font-bold text-slate-300">{totals.solids.toFixed(2)} m³</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">DAF Float</div>
                  <div className="text-lg font-bold text-orange-400">{totals.float.toFixed(1)} kg</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Energy</div>
                  <div className="text-lg font-bold text-yellow-400">{totals.energy.toFixed(0)} kWh</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Specific</div>
                  <div className="text-lg font-bold text-slate-300">{totals.feed > 0 ? (totals.energy / totals.feed).toFixed(2) : '0.00'} kWh/m³</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TRICANTER TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'tricanter' && (
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-slate-800 rounded p-3 border border-slate-700">
              <h4 className="text-xs text-slate-400 mb-2">Interface Position</h4>
              <div className="relative h-16 bg-gradient-to-r from-amber-700 via-blue-600 to-slate-500 rounded overflow-hidden mb-3">
                <div className="absolute left-0 top-0 h-full bg-amber-600/50" style={{ width: `${(tricanter.paringDiscRadius - 80) / 140 * 100}%` }} />
                <div className="absolute top-0 h-full w-0.5 bg-white" style={{ left: `${(proc.interfaceRadius - 80) / 140 * 100}%` }} />
                <div className="absolute bottom-0 h-3 w-0.5 bg-amber-300" style={{ left: `${(tricanter.paringDiscRadius - 80) / 140 * 100}%` }} />
                <div className="absolute bottom-0 h-3 w-0.5 bg-blue-300" style={{ left: `${(tricanter.weirPlateRadius - 80) / 140 * 100}%` }} />
              </div>
              <div className={`text-center text-xs p-1 rounded ${proc.interfaceQuality >= 0.85 ? 'bg-green-500/20 text-green-400' : proc.interfaceQuality >= 0.7 ? 'bg-yellow-500/20 text-yellow-400' : 'bg-red-500/20 text-red-400'}`}>
                Quality: {(proc.interfaceQuality * 100).toFixed(0)}%
              </div>
              <div className="space-y-3 mt-3">
                <div>
                  <div className="flex justify-between text-xs"><span className="text-blue-400">Weir Plate</span><span>{tricanter.weirPlateRadius} mm</span></div>
                  <input type="range" min={120} max={220} value={tricanter.weirPlateRadius} onChange={e => setTricanter(p => ({...p, weirPlateRadius: Number(e.target.value)}))} className="w-full h-1 accent-blue-500" />
                </div>
                <div>
                  <div className="flex justify-between text-xs"><span className="text-amber-400">Paring Disc</span><span>{tricanter.paringDiscRadius} mm</span></div>
                  <input type="range" min={80} max={160} value={tricanter.paringDiscRadius} onChange={e => setTricanter(p => ({...p, paringDiscRadius: Number(e.target.value)}))} className="w-full h-1 accent-amber-500" />
                </div>
                <div>
                  <div className="flex justify-between text-xs"><span className="text-purple-400">Diff Speed</span><span>{tricanter.diffSpeedSetpoint} RPM</span></div>
                  <input type="range" min={2} max={45} value={tricanter.diffSpeedSetpoint} onChange={e => setTricanter(p => ({...p, diffSpeedSetpoint: Number(e.target.value)}))} className="w-full h-1 accent-purple-500" />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="bg-slate-800 rounded p-3 border border-slate-700">
                <div className="flex justify-between text-xs mb-2"><span className="text-slate-400">Scroll Torque</span><span className={proc.scrollTorque > tricanter.torqueAlarm ? 'text-red-400' : 'text-green-400'}>{proc.scrollTorque.toFixed(0)} Nm</span></div>
                <div className="relative h-4 bg-slate-700 rounded overflow-hidden">
                  <div className="absolute left-0 top-0 h-full bg-green-600/40" style={{ width: `${(tricanter.torqueWarning / tricanter.torqueTrip) * 100}%` }} />
                  <div className="absolute top-0 h-full bg-yellow-600/40" style={{ left: `${(tricanter.torqueWarning / tricanter.torqueTrip) * 100}%`, width: `${((tricanter.torqueAlarm - tricanter.torqueWarning) / tricanter.torqueTrip) * 100}%` }} />
                  <div className="absolute top-0 h-full bg-red-600/40" style={{ left: `${(tricanter.torqueAlarm / tricanter.torqueTrip) * 100}%` }} />
                  <div className="absolute top-0 h-full w-1 bg-white" style={{ left: `${Math.min(proc.scrollTorque / tricanter.torqueTrip * 100, 100)}%` }} />
                </div>
              </div>
              <div className="bg-slate-800 rounded p-3 border border-slate-700">
                <h4 className="text-xs text-slate-400 mb-2">Product Quality</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-[10px] text-slate-500">Oil Moisture</div>
                    <div className={`text-lg font-bold ${proc.oilMoisture <= 8 ? 'text-green-400' : 'text-yellow-400'}`}>{proc.oilMoisture.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Cake Moisture</div>
                    <div className={`text-lg font-bold ${proc.cakeMoisture <= 20 ? 'text-green-400' : 'text-red-400'}`}>{proc.cakeMoisture.toFixed(1)}%</div>
                  </div>
                </div>
              </div>
              <div className="bg-slate-800 rounded p-3 border border-slate-700">
                <h4 className="text-xs text-slate-400 mb-2">Parameters</h4>
                <div className="grid grid-cols-2 gap-1 text-xs">
                  <div className="flex justify-between"><span className="text-slate-500">Pond Depth:</span><span>{proc.pondDepth} mm</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">G-Force:</span><span>{proc.gForce.toFixed(0)} G</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Vibration:</span><span>{proc.vibration.toFixed(2)} mm/s</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Power:</span><span>{proc.motorPower.toFixed(1)} kW</span></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* DAF TAB - MAK Water DAF System */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'daf' && (
          <div className="space-y-4">
            {/* Header with MAK Water branding */}
            <div className="bg-gradient-to-r from-cyan-900 to-blue-900 rounded-lg p-4 border border-cyan-600">
              <div className="flex justify-between items-center">
                <div>
                  <h2 className="text-xl font-bold text-cyan-400">MAK Water DAF System</h2>
                  <p className="text-sm text-slate-300">Dissolved Air Flotation - Counter Current Design</p>
                  <p className="text-xs text-slate-400 mt-1">Model: DAF-10 | 10 m³/hr | SAL-PDS-012</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Status</div>
                    <div className={`text-lg font-bold ${daf.enabled ? 'text-green-400' : 'text-red-400'}`}>
                      {daf.enabled ? 'ONLINE' : 'OFFLINE'}
                    </div>
                  </div>
                  <button onClick={() => setDaf(p => ({...p, enabled: !p.enabled}))} className={`px-6 py-3 rounded-lg text-sm font-bold transition-colors ${daf.enabled ? 'bg-green-500 hover:bg-green-400 text-white' : 'bg-slate-600 hover:bg-slate-500 text-slate-300'}`}>
                    {daf.enabled ? 'STOP DAF' : 'START DAF'}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              {/* DAF Visualization */}
              <div className="col-span-2 bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-medium text-slate-400 mb-3">Flotation Cell Visualization</h4>
                
                {/* Large DAF diagram */}
                <div className="relative h-64 bg-gradient-to-b from-slate-700 via-blue-900 to-blue-950 rounded-lg border-2 border-cyan-600 overflow-hidden">
                  {/* Float layer at top */}
                  <div className="absolute top-0 left-0 right-0 h-12 bg-gradient-to-b from-orange-500/90 via-orange-600/70 to-transparent">
                    <div className="absolute top-2 left-4 text-xs text-orange-200 font-medium">Float/Sludge Layer</div>
                    {/* Skimmer */}
                    <div className="absolute top-6 right-8 w-20 h-3 bg-slate-400 rounded shadow-lg">
                      <div className="absolute -left-1 top-0 w-2 h-3 bg-slate-500 rounded-l" />
                    </div>
                    <div className="absolute top-10 right-12 text-[10px] text-slate-300">Skimmer</div>
                  </div>

                  {/* Bubbles animation */}
                  {daf.enabled && isRunning && [...Array(30)].map((_, i) => (
                    <div key={i} className="absolute rounded-full bg-white/30 animate-bounce" style={{
                      width: `${2 + Math.random() * 4}px`,
                      height: `${2 + Math.random() * 4}px`,
                      left: `${10 + Math.random() * 80}%`,
                      bottom: `${5 + Math.random() * 60}%`,
                      animationDelay: `${Math.random() * 3}s`,
                      animationDuration: `${1.5 + Math.random() * 2}s`,
                    }} />
                  ))}

                  {/* Inlet */}
                  <div className="absolute left-0 top-1/3 w-8 h-8 bg-blue-500 rounded-r flex items-center justify-center">
                    <ArrowRight className="w-4 h-4 text-white" />
                  </div>
                  <div className="absolute left-10 top-1/3 text-xs text-blue-300">
                    Inlet<br/>{proc.dafInfluentFlow.toFixed(1)} m³/h<br/>{proc.centrifugeOiW.toFixed(0)} ppm
                  </div>

                  {/* Saturator injection point */}
                  <div className="absolute bottom-4 left-1/4 flex flex-col items-center">
                    <div className="w-6 h-6 bg-cyan-500 rounded-full flex items-center justify-center">
                      <Wind className="w-3 h-3 text-white" />
                    </div>
                    <div className="text-[10px] text-cyan-300 mt-1">Air Injection</div>
                  </div>

                  {/* Weir / Outlet */}
                  <div className="absolute right-0 top-1/2 w-8 h-12 bg-green-600 rounded-l flex items-center justify-center">
                    <ArrowRight className="w-4 h-4 text-white" />
                  </div>
                  <div className="absolute right-10 top-1/2 text-xs text-green-300 text-right">
                    Effluent<br/>{proc.waterOut.toFixed(1)} m³/h<br/>{proc.dafEffluentOiW.toFixed(0)} ppm
                  </div>

                  {/* Sludge outlet */}
                  <div className="absolute left-1/3 top-0 w-8 h-6 bg-orange-600 rounded-b flex items-center justify-center">
                    <ChevronDown className="w-4 h-4 text-white" />
                  </div>
                  <div className="absolute left-1/3 top-7 text-[10px] text-orange-300 ml-10">
                    To Float Tank<br/>{proc.dafFloatRate.toFixed(1)} kg/h
                  </div>

                  {/* Center info */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="bg-slate-800/80 rounded-lg p-4 text-center">
                      <div className="text-3xl font-bold text-cyan-400">{proc.dafOilRemoval.toFixed(0)}%</div>
                      <div className="text-xs text-slate-400">FOG Removal</div>
                      <div className="text-lg font-bold text-blue-400 mt-2">{proc.dafTSSRemoval.toFixed(0)}%</div>
                      <div className="text-xs text-slate-400">TSS Removal</div>
                    </div>
                  </div>
                </div>

                {/* MAK Water specs */}
                <div className="grid grid-cols-4 gap-3 mt-4 text-xs">
                  <div className="bg-slate-700 rounded p-2">
                    <div className="text-slate-400">Design Flow</div>
                    <div className="text-lg font-bold text-white">10 m³/h</div>
                  </div>
                  <div className="bg-slate-700 rounded p-2">
                    <div className="text-slate-400">Max Inlet TSS</div>
                    <div className="text-lg font-bold text-white">10,000 mg/L</div>
                  </div>
                  <div className="bg-slate-700 rounded p-2">
                    <div className="text-slate-400">FOG Removal</div>
                    <div className="text-lg font-bold text-cyan-400">85-95%</div>
                  </div>
                  <div className="bg-slate-700 rounded p-2">
                    <div className="text-slate-400">TSS Removal</div>
                    <div className="text-lg font-bold text-blue-400">70-99%</div>
                  </div>
                </div>
              </div>

              {/* DAF Controls Panel */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-medium text-cyan-400 mb-4">DAF Controls</h4>
                
                <div className="space-y-5">
                  {/* Saturator Pressure */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-cyan-400">Saturator Pressure</span>
                      <span className="text-white font-bold">{daf.saturatorPressure.toFixed(1)} bar</span>
                    </div>
                    <input type="range" min={35} max={65} value={daf.saturatorPressure * 10} onChange={e => setDaf(p => ({...p, saturatorPressure: Number(e.target.value) / 10}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-500" />
                    <div className="flex justify-between text-[10px] text-slate-500 mt-1">
                      <span>3.5 bar (coarse)</span>
                      <span>6.5 bar (fine)</span>
                    </div>
                  </div>

                  {/* Recycle Ratio */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-cyan-400">Recycle Ratio</span>
                      <span className="text-white font-bold">{(daf.recycleRatio * 100).toFixed(0)}%</span>
                    </div>
                    <input type="range" min={10} max={50} value={daf.recycleRatio * 100} onChange={e => setDaf(p => ({...p, recycleRatio: Number(e.target.value) / 100}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-cyan-500" />
                  </div>

                  {/* Coagulant Dosing */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-green-400">Coagulant (PAC/FeCl₃)</span>
                      <span className="text-white font-bold">{daf.coagulantDose} mg/L</span>
                    </div>
                    <input type="range" min={0} max={100} value={daf.coagulantDose} onChange={e => setDaf(p => ({...p, coagulantDose: Number(e.target.value)}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-green-500" />
                  </div>

                  {/* Flocculant/Polymer Dosing */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-purple-400">Polymer/Flocculant</span>
                      <span className="text-white font-bold">{daf.flocculantDose.toFixed(1)} mg/L</span>
                    </div>
                    <input type="range" min={0} max={100} value={daf.flocculantDose * 10} onChange={e => setDaf(p => ({...p, flocculantDose: Number(e.target.value) / 10}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-purple-500" />
                  </div>

                  {/* Retention Time */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-blue-400">Retention Time</span>
                      <span className="text-white font-bold">{daf.retentionTime} min</span>
                    </div>
                    <input type="range" min={10} max={40} value={daf.retentionTime} onChange={e => setDaf(p => ({...p, retentionTime: Number(e.target.value)}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500" />
                  </div>

                  {/* Skimmer Speed */}
                  <div>
                    <div className="flex justify-between text-sm mb-2">
                      <span className="text-orange-400">Skimmer Speed</span>
                      <span className="text-white font-bold">{daf.skimmerSpeed}%</span>
                    </div>
                    <input type="range" min={0} max={100} value={daf.skimmerSpeed} onChange={e => setDaf(p => ({...p, skimmerSpeed: Number(e.target.value)}))} className="w-full h-3 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-orange-500" />
                  </div>
                </div>
              </div>
            </div>

            {/* Performance & Operating Data */}
            <div className="grid grid-cols-3 gap-4">
              {/* Effluent Quality */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-medium text-slate-400 mb-3">Effluent Quality</h4>
                <div className="space-y-3">
                  <div className={`p-3 rounded border ${proc.dafEffluentOiW <= targets.dafEffluent ? 'bg-green-500/20 border-green-500' : 'bg-yellow-500/20 border-yellow-500'}`}>
                    <div className="flex justify-between text-sm">
                      <span>Oil in Water (FOG)</span>
                      {proc.dafEffluentOiW <= targets.dafEffluent ? <CheckCircle className="w-5 h-5 text-green-500" /> : <AlertTriangle className="w-5 h-5 text-yellow-500" />}
                    </div>
                    <div className="text-2xl font-bold mt-1">{proc.dafEffluentOiW.toFixed(1)} mg/L</div>
                    <div className="text-xs text-slate-400">Target: ≤{targets.dafEffluent} mg/L</div>
                  </div>
                  <div className="p-3 rounded border bg-slate-700 border-slate-600">
                    <div className="text-sm text-slate-400">TSS</div>
                    <div className="text-2xl font-bold text-blue-400">{proc.dafEffluentTSS.toFixed(1)} mg/L</div>
                  </div>
                  <div className="p-3 rounded border bg-slate-700 border-slate-600">
                    <div className="text-sm text-slate-400">Turbidity</div>
                    <div className="text-2xl font-bold text-cyan-400">{proc.turbidity.toFixed(0)} NTU</div>
                  </div>
                </div>
              </div>

              {/* Operating Parameters */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-medium text-slate-400 mb-3">Operating Parameters</h4>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between p-2 bg-slate-700 rounded">
                    <span className="text-slate-400">Inlet Flow</span>
                    <span className="font-bold">{proc.dafInfluentFlow.toFixed(1)} m³/h</span>
                  </div>
                  <div className="flex justify-between p-2 bg-slate-700 rounded">
                    <span className="text-slate-400">Surface Loading</span>
                    <span className="font-bold">{(proc.dafInfluentFlow / daf.surfaceArea).toFixed(1)} m³/m²/h</span>
                  </div>
                  <div className="flex justify-between p-2 bg-slate-700 rounded">
                    <span className="text-slate-400">Bubble Size</span>
                    <span className="font-bold">{proc.dafBubbleSize.toFixed(0)} μm</span>
                  </div>
                  <div className="flex justify-between p-2 bg-slate-700 rounded">
                    <span className="text-slate-400">Float Production</span>
                    <span className="font-bold text-orange-400">{proc.dafFloatRate.toFixed(2)} kg/h</span>
                  </div>
                  <div className="flex justify-between p-2 bg-slate-700 rounded">
                    <span className="text-slate-400">Power Draw</span>
                    <span className="font-bold text-yellow-400">{proc.dafPower.toFixed(1)} kW</span>
                  </div>
                </div>
              </div>

              {/* Float Tank */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-medium text-slate-400 mb-3">Float/Sludge Hopper</h4>
                <div className="relative h-40 bg-slate-700 rounded-lg border border-orange-500 overflow-hidden mb-3">
                  <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-orange-700 to-orange-500 transition-all duration-500" style={{ height: `${floatTank.level}%` }} />
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-2xl font-bold text-white drop-shadow">{floatTank.level.toFixed(0)}%</span>
                    <span className="text-xs text-orange-200">of {floatTank.volume} kL</span>
                  </div>
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Volume</span>
                    <span>{(floatTank.level * floatTank.volume / 100).toFixed(1)} kL</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Float</span>
                    <span className="font-bold">{totals.float.toFixed(1)} kg</span>
                  </div>
                </div>
                {floatTank.level > 80 && (
                  <div className="mt-3 p-2 bg-yellow-500/20 border border-yellow-500 rounded text-xs text-yellow-400">
                    <AlertTriangle className="w-4 h-4 inline mr-1" />
                    Float tank high - arrange pump-out
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* CHEMICALS DOSING CONTROL TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'chemicals' && (() => {
          // Use live process values for metrics
          const zetaPotential = proc.chemZetaPotential || chemicals.ferric.zetaPotential;
          const flocDiameter = proc.chemFlocSize || 80 * chemicals.flocculant.flocSizeMult;
          const demulCoverage = chemicals.demulsifier.langmuirK * chemicals.demulsifier.actualDose / 
                               (1 + chemicals.demulsifier.langmuirK * chemicals.demulsifier.actualDose);
          const emulsionBreaking = Math.min(100, demulCoverage * 100);
          const foamLevel = proc.foamLevel !== undefined ? proc.foamLevel : chemicals.antifoam.foamLevel;
          const lsi = proc.lsi !== undefined ? proc.lsi : chemicals.scaleInhibitor.lsi;
          const scalingRisk = proc.scalingRisk || Math.max(0, lsi * 40);
          const totalChemCost = Object.values(chemicals).reduce((sum, c) => sum + c.sessionCost, 0);
          const mixingEfficiency = 85 + (chemicals.flocculant.effectiveness - 80) * 0.5;
          
          // Helper to update a chemical property
          const updateChem = (chemKey, updates) => {
            setChemicals(prev => ({
              ...prev,
              [chemKey]: { ...prev[chemKey], ...updates }
            }));
          };
          
          // Mode options
          const modeOptions = ['MANUAL', 'RATIO', 'FEEDBACK', 'CASCADE', 'FIXED'];
          
          return (
          <div className="space-y-4">
            {/* Header with KPIs */}
            <div className="bg-gradient-to-r from-purple-900 to-indigo-900 rounded-lg p-4 border border-purple-600">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-lg font-bold text-purple-300">🧪 Chemical Dosing Control System</h3>
                  <p className="text-xs text-purple-400">Real-time adaptive dosing with ratio, feedback & cascade control | Feed: {proc.feedFlow.toFixed(1)} m³/h</p>
                </div>
                <div className="flex gap-4">
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Oil Efficiency:</div>
                    <div className={`text-xl font-bold ${proc.oilEff > 90 ? 'text-green-400' : proc.oilEff > 80 ? 'text-yellow-400' : 'text-red-400'}`}>{proc.oilEff.toFixed(1)}%</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Total Chemical Cost:</div>
                    <div className="text-xl font-bold text-amber-400">${totalChemCost.toFixed(2)}/session</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Mixing Efficiency:</div>
                    <div className="text-xl font-bold text-green-400">{mixingEfficiency.toFixed(1)}%</div>
                  </div>
                </div>
              </div>
              
              {/* Process Metrics Row - LIVE VALUES */}
              <div className="grid grid-cols-5 gap-3">
                <div className={`bg-slate-800/50 p-3 rounded border ${Math.abs(zetaPotential) < 5 ? 'border-green-500' : 'border-slate-600'}`}>
                  <div className="text-xs text-red-400">Zeta Potential</div>
                  <div className={`text-2xl font-bold ${Math.abs(zetaPotential) < 5 ? 'text-green-300' : 'text-red-300'}`}>{zetaPotential.toFixed(1)} mV</div>
                  <div className="text-xs text-slate-500">Target: 0 mV (isoelectric)</div>
                </div>
                <div className="bg-slate-800/50 p-3 rounded border border-slate-600">
                  <div className="text-xs text-blue-400">Floc Diameter</div>
                  <div className="text-2xl font-bold text-blue-300">{flocDiameter.toFixed(0)} μm</div>
                  <div className="text-xs text-slate-500">Base: 80 μm</div>
                </div>
                <div className={`bg-slate-800/50 p-3 rounded border ${emulsionBreaking > 50 ? 'border-green-500' : 'border-slate-600'}`}>
                  <div className="text-xs text-green-400">Emulsion Breaking</div>
                  <div className={`text-2xl font-bold ${emulsionBreaking > 50 ? 'text-green-300' : 'text-yellow-300'}`}>{emulsionBreaking.toFixed(1)} %</div>
                  <div className="text-xs text-slate-500">Higher = better separation</div>
                </div>
                <div className={`bg-slate-800/50 p-3 rounded border ${foamLevel < 10 ? 'border-green-500' : foamLevel < 20 ? 'border-yellow-500' : 'border-red-500'}`}>
                  <div className="text-xs text-orange-400">Foam Level</div>
                  <div className={`text-2xl font-bold ${foamLevel < 10 ? 'text-green-300' : foamLevel < 20 ? 'text-yellow-300' : 'text-red-300'}`}>{foamLevel.toFixed(1)} %</div>
                  <div className="text-xs text-slate-500">Target: &lt;10%</div>
                </div>
                <div className={`bg-slate-800/50 p-3 rounded border ${scalingRisk < 20 ? 'border-green-500' : scalingRisk < 50 ? 'border-yellow-500' : 'border-red-500'}`}>
                  <div className="text-xs text-cyan-400">Scaling Risk</div>
                  <div className={`text-2xl font-bold ${scalingRisk < 20 ? 'text-green-300' : scalingRisk < 50 ? 'text-yellow-300' : 'text-red-300'}`}>{scalingRisk.toFixed(1)} %</div>
                  <div className="text-xs text-slate-500">LSI: {lsi.toFixed(2)}</div>
                </div>
              </div>
            </div>

            {/* Process Effect Indicators */}
            <div className="bg-slate-800 rounded-lg p-3 border border-cyan-600">
              <div className="flex items-center justify-between">
                <span className="text-sm text-cyan-400 font-medium">⚡ Live Process Effects</span>
                <div className="flex gap-6 text-sm">
                  <div>Solids Eff: <span className={`font-bold ${proc.solidsEff > 95 ? 'text-green-400' : 'text-yellow-400'}`}>{proc.solidsEff.toFixed(1)}%</span></div>
                  <div>TSS Out: <span className="font-bold text-blue-400">{proc.dafEffluentTSS.toFixed(0)} mg/L</span></div>
                  <div>pH: <span className={`font-bold ${proc.pH >= 6.5 && proc.pH <= 7.5 ? 'text-green-400' : 'text-yellow-400'}`}>{proc.pH?.toFixed(2) || '7.20'}</span></div>
                  <div>Turbidity: <span className="font-bold text-cyan-400">{proc.turbidity?.toFixed(0) || '0'} NTU</span></div>
                </div>
              </div>
            </div>

            {/* Chemical Cards - 2 columns */}
            <div className="grid grid-cols-2 gap-4">
              
              {/* CHEM-001: Demulsifier */}
              <div className="bg-slate-800 rounded-lg p-4 border border-yellow-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">🧴</span>
                    <div>
                      <h4 className="font-bold text-yellow-400">{chemicals.demulsifier.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.demulsifier.id}</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.demulsifier.enabled} 
                      onChange={e => updateChem('demulsifier', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">Mode</label>
                    <select value={chemicals.demulsifier.mode} 
                      onChange={e => updateChem('demulsifier', {mode: e.target.value})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1">
                      {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Ratio (ppm/% oil)</label>
                    <input type="number" value={chemicals.demulsifier.ratioPpm}
                      onChange={e => updateChem('demulsifier', {ratioPpm: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual Dose:</span>
                    <span className="text-yellow-400 font-bold">{chemicals.demulsifier.actualDose.toFixed(1)} ppm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pump Rate:</span>
                    <span>{chemicals.demulsifier.pumpRate.toFixed(2)} L/h</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pump Output:</span>
                    <span>{(chemicals.demulsifier.pumpRate / chemicals.demulsifier.pumpCapacity * 100).toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Surface Coverage:</span>
                    <span>{(chemicals.demulsifier.actualDose * chemicals.demulsifier.langmuirK / (1 + chemicals.demulsifier.actualDose * chemicals.demulsifier.langmuirK) * 100).toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.demulsifier.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.demulsifier.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Langmuir K: {chemicals.demulsifier.langmuirK} | Optimal: {chemicals.demulsifier.optimalMin}-{chemicals.demulsifier.optimalMax} ppm</div>
              </div>

              {/* CHEM-002: Polymer Flocculant */}
              <div className="bg-slate-800 rounded-lg p-4 border border-green-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">🔗</span>
                    <div>
                      <h4 className="font-bold text-green-400">{chemicals.flocculant.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.flocculant.id}</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.flocculant.enabled}
                      onChange={e => updateChem('flocculant', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">Mode</label>
                    <select value={chemicals.flocculant.mode}
                      onChange={e => updateChem('flocculant', {mode: e.target.value})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1">
                      {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Ratio (ppm/% solids)</label>
                    <input type="number" value={chemicals.flocculant.ratioPpm}
                      onChange={e => updateChem('flocculant', {ratioPpm: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual Dose:</span>
                    <span className="text-green-400 font-bold">{chemicals.flocculant.actualDose.toFixed(1)} ppm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pump Rate:</span>
                    <span>{chemicals.flocculant.pumpRate.toFixed(2)} L/h</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Floc Size Mult:</span>
                    <span>{chemicals.flocculant.flocSizeMult.toFixed(2)}×</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Effectiveness:</span>
                    <span>{chemicals.flocculant.effectiveness.toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.flocculant.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.flocculant.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Bridging: {chemicals.flocculant.bridgingFactor}× | Overdose threshold: {chemicals.flocculant.overdoseThreshold} ppm</div>
              </div>

              {/* CHEM-003: Ferric Chloride */}
              <div className="bg-slate-800 rounded-lg p-4 border border-orange-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">⚡</span>
                    <div>
                      <h4 className="font-bold text-orange-400">{chemicals.ferric.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.ferric.id}</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.ferric.enabled}
                      onChange={e => updateChem('ferric', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">Mode</label>
                    <select value={chemicals.ferric.mode}
                      onChange={e => updateChem('ferric', {mode: e.target.value})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1">
                      {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Target ζ (mV)</label>
                    <input type="number" value={chemicals.ferric.targetZeta}
                      onChange={e => updateChem('ferric', {targetZeta: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual Dose:</span>
                    <span className="text-orange-400 font-bold">{chemicals.ferric.actualDose.toFixed(1)} ppm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Zeta Potential:</span>
                    <span className="text-red-400">{zetaPotential.toFixed(1)} mV</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Effectiveness:</span>
                    <span>{chemicals.ferric.effectiveness.toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.ferric.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.ferric.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Fe³⁺ valence: {chemicals.ferric.valence} | Schulze-Hardy Rule</div>
              </div>

              {/* CHEM-004: Sulfuric Acid */}
              <div className="bg-slate-800 rounded-lg p-4 border border-red-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">🔴</span>
                    <div>
                      <h4 className="font-bold text-red-400">{chemicals.acid.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.acid.id} - pH Control</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.acid.enabled}
                      onChange={e => updateChem('acid', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">pH Setpoint</label>
                    <input type="number" step="0.1" value={chemicals.acid.setpoint}
                      onChange={e => updateChem('acid', {setpoint: parseFloat(e.target.value) || 7})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Current pH</label>
                    <div className="w-full bg-slate-600 rounded px-2 py-1 text-sm mt-1 text-right text-2xl font-bold text-cyan-400">
                      {proc.P1_pH.toFixed(2)}
                    </div>
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Dose Rate:</span>
                    <span className="text-red-400 font-bold">{chemicals.acid.doseRate.toFixed(1)} mL/m³</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pump Rate:</span>
                    <span>{chemicals.acid.pumpRate.toFixed(2)} L/h</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.acid.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.acid.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Henderson-Hasselbalch | Buffer: {chemicals.acid.bufferCapacity} mol/L/pH</div>
              </div>

              {/* CHEM-005: Caustic Soda */}
              <div className="bg-slate-800 rounded-lg p-4 border border-blue-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">🔵</span>
                    <div>
                      <h4 className="font-bold text-blue-400">{chemicals.caustic.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.caustic.id} - pH Control</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.caustic.enabled}
                      onChange={e => updateChem('caustic', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">pH Setpoint</label>
                    <input type="number" step="0.1" value={chemicals.caustic.setpoint}
                      onChange={e => updateChem('caustic', {setpoint: parseFloat(e.target.value) || 7})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Current pH</label>
                    <div className="w-full bg-slate-600 rounded px-2 py-1 text-sm mt-1 text-right text-2xl font-bold text-cyan-400">
                      {proc.P1_pH.toFixed(2)}
                    </div>
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Dose Rate:</span>
                    <span className="text-blue-400 font-bold">{chemicals.caustic.doseRate.toFixed(1)} mL/m³</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Pump Rate:</span>
                    <span>{chemicals.caustic.pumpRate.toFixed(2)} L/h</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.caustic.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.caustic.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Henderson-Hasselbalch | Buffer: {chemicals.caustic.bufferCapacity} mol/L/pH</div>
              </div>

              {/* CHEM-006: Scale Inhibitor */}
              <div className="bg-slate-800 rounded-lg p-4 border border-teal-600">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">💎</span>
                    <div>
                      <h4 className="font-bold text-teal-400">{chemicals.scaleInhibitor.name}</h4>
                      <p className="text-xs text-slate-500">{chemicals.scaleInhibitor.id}</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={chemicals.scaleInhibitor.enabled}
                      onChange={e => updateChem('scaleInhibitor', {enabled: e.target.checked})}
                      className="w-4 h-4 rounded" />
                    <span className="text-xs text-slate-400">Enabled</span>
                  </label>
                </div>
                
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <label className="text-xs text-slate-400">Mode</label>
                    <select value={chemicals.scaleInhibitor.mode}
                      onChange={e => updateChem('scaleInhibitor', {mode: e.target.value})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1">
                      {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-400">Dose (ppm)</label>
                    <input type="number" value={chemicals.scaleInhibitor.setpoint}
                      onChange={e => updateChem('scaleInhibitor', {setpoint: parseFloat(e.target.value) || 0, actualDose: parseFloat(e.target.value) || 0})}
                      className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                  </div>
                </div>
                
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual Dose:</span>
                    <span className="text-teal-400 font-bold">{chemicals.scaleInhibitor.actualDose.toFixed(1)} ppm</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">LSI:</span>
                    <span className={lsi > 0 ? 'text-red-400' : 'text-green-400'}>{lsi.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Effectiveness:</span>
                    <span>{chemicals.scaleInhibitor.effectiveness.toFixed(1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Inventory:</span>
                    <span>{chemicals.scaleInhibitor.inventory} L</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-700 pt-2">
                    <span className="text-slate-400">Session Cost:</span>
                    <span className="text-amber-400 font-bold">${chemicals.scaleInhibitor.sessionCost.toFixed(2)}</span>
                  </div>
                </div>
                <div className="mt-2 text-xs text-slate-500">Threshold inhibition | LSI threshold: {chemicals.scaleInhibitor.lsiThreshold}</div>
              </div>
            </div>

            {/* Antifoam - full width */}
            <div className="bg-slate-800 rounded-lg p-4 border border-pink-600">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <span className="text-2xl">🫧</span>
                  <div>
                    <h4 className="font-bold text-pink-400">{chemicals.antifoam.name}</h4>
                    <p className="text-xs text-slate-500">{chemicals.antifoam.id}</p>
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={chemicals.antifoam.enabled}
                    onChange={e => updateChem('antifoam', {enabled: e.target.checked})}
                    className="w-4 h-4 rounded" />
                  <span className="text-xs text-slate-400">Enabled</span>
                </label>
              </div>
              
              <div className="grid grid-cols-4 gap-4">
                <div>
                  <label className="text-xs text-slate-400">Mode</label>
                  <select value={chemicals.antifoam.mode}
                    onChange={e => updateChem('antifoam', {mode: e.target.value})}
                    className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1">
                    {modeOptions.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-slate-400">Setpoint (ppm)</label>
                  <input type="number" value={chemicals.antifoam.setpoint}
                    onChange={e => updateChem('antifoam', {setpoint: parseFloat(e.target.value) || 0, actualDose: parseFloat(e.target.value) || 0})}
                    className="w-full bg-slate-700 rounded px-2 py-1 text-sm mt-1 text-right" />
                </div>
                <div className="col-span-2 grid grid-cols-4 gap-2 text-sm">
                  <div>
                    <div className="text-xs text-slate-400">Actual Dose</div>
                    <div className="text-pink-400 font-bold">{chemicals.antifoam.actualDose.toFixed(1)} ppm</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Foam Level</div>
                    <div className="font-bold">{foamLevel.toFixed(1)}%</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Effectiveness</div>
                    <div>{chemicals.antifoam.effectiveness}%</div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Inventory</div>
                    <div>{chemicals.antifoam.inventory} L</div>
                  </div>
                </div>
              </div>
              <div className="mt-2 text-xs text-slate-500">Persistence: {(chemicals.antifoam.persistence * 100).toFixed(0)}% | Break time: {chemicals.antifoam.breakTime}s</div>
            </div>

            {/* Scientific Principles */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-600">
              <h4 className="font-bold text-slate-300 mb-3">📚 Scientific Principles Applied</h4>
              <div className="grid grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-cyan-400 font-medium">Langmuir Adsorption</div>
                  <div className="text-xs text-slate-400">θ = KC/(1+KC) - Surface coverage model for demulsifier effectiveness</div>
                </div>
                <div>
                  <div className="text-green-400 font-medium">Smoluchowski Kinetics</div>
                  <div className="text-xs text-slate-400">Collision-based flocculation rate proportional to concentration²</div>
                </div>
                <div>
                  <div className="text-orange-400 font-medium">Schulze-Hardy Rule</div>
                  <div className="text-xs text-slate-400">CCC ∝ z⁻⁶ - Charge neutralization by multivalent ions</div>
                </div>
                <div>
                  <div className="text-red-400 font-medium">Henderson-Hasselbalch</div>
                  <div className="text-xs text-slate-400">pH = pKa + log([A⁻]/[HA]) - Buffer chemistry for pH control</div>
                </div>
                <div>
                  <div className="text-teal-400 font-medium">Langelier Saturation Index</div>
                  <div className="text-xs text-slate-400">LSI = pH - pHs - Scale formation prediction</div>
                </div>
                <div>
                  <div className="text-purple-400 font-medium">Arrhenius Kinetics</div>
                  <div className="text-xs text-slate-400">k = A·exp(-Ea/RT) - Temperature dependence of reactions</div>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* POWER DEMAND TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'power' && (
          <div className="space-y-4">
            {/* Header with Total Power */}
            <div className="bg-gradient-to-r from-yellow-900 to-orange-900 rounded-lg p-4 border border-yellow-600">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-yellow-300">⚡ Site Power Demand</h3>
                  <p className="text-xs text-yellow-400">Real-time electrical load monitoring</p>
                </div>
                <div className="flex gap-6">
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Total Site Load</div>
                    <div className="text-3xl font-bold text-yellow-400">{proc.totalPower?.toFixed(1) || '0'} kW</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-400">Energy This Session</div>
                    <div className="text-xl font-bold text-green-400">{totals.energy?.toFixed(1) || '0'} kWh</div>
                  </div>
                </div>
              </div>
              
              {/* Power Category Bars */}
              <div className="mt-4 grid grid-cols-3 gap-4">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-orange-400">Process Equipment</span>
                    <span className="text-white">{proc.powerProcess?.toFixed(1) || '0'} kW</span>
                  </div>
                  <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-orange-600 to-orange-400" style={{ width: `${Math.min(100, (proc.powerProcess || 0) / 250 * 100)}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-blue-400">Pumps & Transfer</span>
                    <span className="text-white">{proc.powerPumps?.toFixed(1) || '0'} kW</span>
                  </div>
                  <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-blue-600 to-blue-400" style={{ width: `${Math.min(100, (proc.powerPumps || 0) / 50 * 100)}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-green-400">Utilities & Services</span>
                    <span className="text-white">{proc.powerUtilities?.toFixed(1) || '0'} kW</span>
                  </div>
                  <div className="h-3 bg-slate-700 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-green-600 to-green-400" style={{ width: `${Math.min(100, (proc.powerUtilities || 0) / 130 * 100)}%` }} />
                  </div>
                </div>
              </div>
            </div>

            {/* Equipment Cards Grid */}
            <div className="grid grid-cols-3 gap-4">
              
              {/* BOGE Compressor Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-cyan-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-cyan-400">🌬️ BOGE S-91</h4>
                    <p className="text-xs text-slate-500">Screw Compressor (VSD)</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-cyan-400">{proc.compressorPower?.toFixed(1) || '0'}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Rated Power</span>
                    <span>{equipment.compressor.motorPower} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">VSD Load</span>
                    <span className={proc.compressorLoad > 80 ? 'text-yellow-400' : 'text-green-400'}>{proc.compressorLoad?.toFixed(0) || '0'}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">FAD Capacity</span>
                    <span>{equipment.compressor.fad} m³/min</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Air Demand</span>
                    <span className="text-cyan-300">{proc.totalAirDemand?.toFixed(2) || '0'} m³/min</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Receiver</span>
                    <span>{equipment.compressor.receiver} L @ {proc.receiverPressure?.toFixed(1) || '10'} bar</span>
                  </div>
                  <div className="h-2 bg-slate-700 rounded-full overflow-hidden mt-2">
                    <div className="h-full bg-cyan-500 transition-all" style={{ width: `${proc.compressorLoad || 0}%` }} />
                  </div>
                  {/* Air demand breakdown */}
                  <div className="mt-3 pt-2 border-t border-slate-600">
                    <div className="text-slate-400 mb-1">Air Demand Breakdown:</div>
                    <div className="flex justify-between text-slate-500">
                      <span>• DAF Saturator</span>
                      <span>{proc.dafAirDemand?.toFixed(2) || '0'} m³/min</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>• Instrument Air</span>
                      <span>{equipment.compressor.airDemand.instruments} m³/min</span>
                    </div>
                    <div className="flex justify-between text-slate-500">
                      <span>• Tools/Leakage</span>
                      <span>{(equipment.compressor.airDemand.pneumaticTools * 0.3 + equipment.compressor.airDemand.leakage).toFixed(1)} m³/min</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tricanter Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-purple-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-purple-400">🔄 Tricanter</h4>
                    <p className="text-xs text-slate-500">Flottweg 20-843A</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-purple-400">{proc.motorPower?.toFixed(1) || '0'}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Motor Rated</span>
                    <span>{equipment.tricanterMotor} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Speed</span>
                    <span>{proc.bowlSpeed?.toFixed(0) || '0'} RPM</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Load</span>
                    <span className={proc.motorPower > 40 ? 'text-yellow-400' : 'text-green-400'}>{((proc.motorPower || 0) / equipment.tricanterMotor * 100).toFixed(0)}%</span>
                  </div>
                </div>
              </div>

              {/* Heater Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-orange-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-orange-400">🔥 Feed Heater</h4>
                    <p className="text-xs text-slate-500">Electric Immersion</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-orange-400">{proc.heaterPower?.toFixed(1) || '0'}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Capacity</span>
                    <span>{equipment.heaterCapacity} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Setpoint</span>
                    <span>{loops.TIC.sp}°C</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Actual</span>
                    <span>{proc.heaterTemp?.toFixed(1) || '0'}°C</span>
                  </div>
                  <div className="h-2 bg-slate-700 rounded-full overflow-hidden mt-2">
                    <div className="h-full bg-orange-500 transition-all" style={{ width: `${(proc.heaterPower || 0) / equipment.heaterCapacity * 100}%` }} />
                  </div>
                </div>
              </div>

              {/* Feed Pump Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-blue-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-blue-400">💧 Feed Pump</h4>
                    <p className="text-xs text-slate-500">{equipment.feedPump.make} {equipment.feedPump.model}</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-blue-400">{proc.feedPumpPower?.toFixed(1) || '0'}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Type</span>
                    <span>{equipment.feedPump.type}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Motor</span>
                    <span>{equipment.feedPump.motorPower} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Flow</span>
                    <span>{proc.feedFlow?.toFixed(1) || '0'} / {equipment.feedPump.maxFlow} m³/h</span>
                  </div>
                </div>
              </div>

              {/* Transfer Pumps Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-green-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-green-400">🔀 Transfer Pumps</h4>
                    <p className="text-xs text-slate-500">Oil / Water / Sludge</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-green-400">{((proc.oilPumpPower || 0) + (proc.waterPumpPower || 0) + (proc.sludgePumpPower || 0)).toFixed(1)}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Oil Transfer ({equipment.oilTransferPump.make})</span>
                    <span className={proc.oilPumpPower > 0 ? 'text-green-400' : 'text-slate-500'}>{proc.oilPumpPower?.toFixed(1) || '0'} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Water Transfer ({equipment.waterTransferPump.make})</span>
                    <span className={proc.waterPumpPower > 0 ? 'text-green-400' : 'text-slate-500'}>{proc.waterPumpPower?.toFixed(1) || '0'} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Sludge ({equipment.sludgePump.make})</span>
                    <span className={proc.sludgePumpPower > 0 ? 'text-green-400' : 'text-slate-500'}>{proc.sludgePumpPower?.toFixed(1) || '0'} kW</span>
                  </div>
                </div>
              </div>

              {/* DAF System Card */}
              <div className="bg-slate-800 rounded-lg p-4 border border-amber-600">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h4 className="text-sm font-bold text-amber-400">🫧 DAF System</h4>
                    <p className="text-xs text-slate-500">Baldwin DAF-15</p>
                  </div>
                  <div className="text-right">
                    <div className="text-xl font-bold text-amber-400">{proc.dafPower?.toFixed(1) || '0'}</div>
                    <div className="text-xs text-slate-400">kW</div>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Saturator Pump</span>
                    <span>{equipment.dafSystem.saturatorPump} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Skimmer Drive</span>
                    <span>{equipment.dafSystem.skimmerDrive} kW</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Saturator Pressure</span>
                    <span>{daf.saturatorPressure} bar</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Recycle Flow</span>
                    <span>{((proc.dafInfluentFlow || 0) * daf.recycleRatio).toFixed(1)} m³/h ({(daf.recycleRatio * 100).toFixed(0)}%)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Air Consumption</span>
                    <span className="text-amber-300">{proc.dafAirLpm?.toFixed(0) || '0'} L/min</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">A/S Ratio</span>
                    <span className={(proc.dafAirSolidsRatio || 0) >= 0.015 && (proc.dafAirSolidsRatio || 0) <= 0.04 ? 'text-green-400' : 'text-yellow-400'}>
                      {proc.dafAirSolidsRatio?.toFixed(2) || '0'} kg/kg
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Status</span>
                    <span className={daf.enabled ? 'text-green-400' : 'text-red-400'}>{daf.enabled ? 'RUNNING' : 'OFF'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Utilities Row */}
            <div className="grid grid-cols-4 gap-4">
              {/* Chemical Pumps */}
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-purple-400">🧪 Chem Dosing</span>
                  <span className="text-sm font-bold text-purple-400">{proc.chemPumpPower?.toFixed(1) || '0'} kW</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">{equipment.chemicalPumps.count} × {equipment.chemicalPumps.make}</div>
              </div>
              
              {/* Instrumentation */}
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-cyan-400">📊 Instrumentation</span>
                  <span className="text-sm font-bold text-cyan-400">{proc.instrumentPower?.toFixed(1) || '0'} kW</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">PLC, SCADA, Analyzers</div>
              </div>
              
              {/* Lighting */}
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-yellow-400">💡 Lighting</span>
                  <span className="text-sm font-bold text-yellow-400">{proc.lightingPower?.toFixed(1) || '0'} kW</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">LED Industrial</div>
              </div>
              
              {/* HVAC */}
              <div className="bg-slate-800 rounded-lg p-3 border border-slate-700">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-blue-400">❄️ HVAC</span>
                  <span className="text-sm font-bold text-blue-400">{proc.hvacPower?.toFixed(1) || '0'} kW</span>
                </div>
                <div className="text-xs text-slate-500 mt-1">Control Room & MCC Cooling</div>
              </div>
            </div>

            {/* Equipment Summary Table */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <h4 className="text-sm font-medium text-slate-400 mb-3">📋 Equipment Register - Power Summary</h4>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-600">
                      <th className="text-left p-2 text-slate-400">Equipment</th>
                      <th className="text-left p-2 text-slate-400">Make/Model</th>
                      <th className="text-left p-2 text-slate-400">Type</th>
                      <th className="text-right p-2 text-slate-400">Rated (kW)</th>
                      <th className="text-right p-2 text-slate-400">Actual (kW)</th>
                      <th className="text-right p-2 text-slate-400">Load %</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-cyan-400">Compressor</td>
                      <td className="p-2">{equipment.compressor.make} {equipment.compressor.model}</td>
                      <td className="p-2">{equipment.compressor.type}</td>
                      <td className="p-2 text-right">{equipment.compressor.motorPower}</td>
                      <td className="p-2 text-right font-mono">{proc.compressorPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{proc.compressorLoad?.toFixed(0) || '0'}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-purple-400">Tricanter Motor</td>
                      <td className="p-2">Flottweg 20-843A</td>
                      <td className="p-2">3-Phase AC</td>
                      <td className="p-2 text-right">{equipment.tricanterMotor}</td>
                      <td className="p-2 text-right font-mono">{proc.motorPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.motorPower || 0) / equipment.tricanterMotor * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-orange-400">Feed Heater</td>
                      <td className="p-2">Electric Immersion</td>
                      <td className="p-2">Resistance</td>
                      <td className="p-2 text-right">{equipment.heaterCapacity}</td>
                      <td className="p-2 text-right font-mono">{proc.heaterPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.heaterPower || 0) / equipment.heaterCapacity * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-blue-400">Feed Pump</td>
                      <td className="p-2">{equipment.feedPump.make} {equipment.feedPump.model}</td>
                      <td className="p-2">{equipment.feedPump.type}</td>
                      <td className="p-2 text-right">{equipment.feedPump.motorPower}</td>
                      <td className="p-2 text-right font-mono">{proc.feedPumpPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.feedPumpPower || 0) / equipment.feedPump.motorPower * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-green-400">Water Transfer</td>
                      <td className="p-2">{equipment.waterTransferPump.make} {equipment.waterTransferPump.model}</td>
                      <td className="p-2">{equipment.waterTransferPump.type}</td>
                      <td className="p-2 text-right">{equipment.waterTransferPump.motorPower}</td>
                      <td className="p-2 text-right font-mono">{proc.waterPumpPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.waterPumpPower || 0) / equipment.waterTransferPump.motorPower * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-amber-400">Oil Transfer</td>
                      <td className="p-2">{equipment.oilTransferPump.make} {equipment.oilTransferPump.model}</td>
                      <td className="p-2">{equipment.oilTransferPump.type}</td>
                      <td className="p-2 text-right">{equipment.oilTransferPump.motorPower}</td>
                      <td className="p-2 text-right font-mono">{proc.oilPumpPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.oilPumpPower || 0) / equipment.oilTransferPump.motorPower * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-slate-400">Sludge Pump</td>
                      <td className="p-2">{equipment.sludgePump.make} {equipment.sludgePump.model}</td>
                      <td className="p-2">{equipment.sludgePump.type}</td>
                      <td className="p-2 text-right">{equipment.sludgePump.motorPower}</td>
                      <td className="p-2 text-right font-mono">{proc.sludgePumpPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{((proc.sludgePumpPower || 0) / equipment.sludgePump.motorPower * 100).toFixed(0)}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-amber-400">DAF System</td>
                      <td className="p-2">Baldwin DAF-15</td>
                      <td className="p-2">Flotation</td>
                      <td className="p-2 text-right">{equipment.dafSystem.totalPower}</td>
                      <td className="p-2 text-right font-mono">{proc.dafPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">{daf.enabled ? '100' : '0'}%</td>
                    </tr>
                    <tr className="border-b border-slate-700">
                      <td className="p-2 text-purple-400">Chemical Pumps</td>
                      <td className="p-2">{equipment.chemicalPumps.make} {equipment.chemicalPumps.model}</td>
                      <td className="p-2">{equipment.chemicalPumps.type}</td>
                      <td className="p-2 text-right">{equipment.chemicalPumps.totalPower}</td>
                      <td className="p-2 text-right font-mono">{proc.chemPumpPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right">-</td>
                    </tr>
                    <tr className="border-b border-slate-700 bg-slate-700/30">
                      <td className="p-2 font-bold text-yellow-400" colSpan="3">TOTAL SITE DEMAND</td>
                      <td className="p-2 text-right font-bold">{(equipment.compressor.motorPower + equipment.tricanterMotor + equipment.heaterCapacity + equipment.feedPump.motorPower + equipment.waterTransferPump.motorPower + equipment.oilTransferPump.motorPower + equipment.sludgePump.motorPower + equipment.dafSystem.totalPower + equipment.chemicalPumps.totalPower + equipment.instrumentation.totalPower + equipment.lighting.totalPower + equipment.hvac.totalPower + equipment.misc.totalPower).toFixed(0)}</td>
                      <td className="p-2 text-right font-bold font-mono text-yellow-400">{proc.totalPower?.toFixed(1) || '0'}</td>
                      <td className="p-2 text-right font-bold">{((proc.totalPower || 0) / (equipment.compressor.motorPower + equipment.tricanterMotor + equipment.heaterCapacity + equipment.feedPump.motorPower + equipment.waterTransferPump.motorPower + equipment.oilTransferPump.motorPower + equipment.sludgePump.motorPower + equipment.dafSystem.totalPower + equipment.chemicalPumps.totalPower + equipment.instrumentation.totalPower + equipment.lighting.totalPower + equipment.hvac.totalPower + equipment.misc.totalPower) * 100).toFixed(0)}%</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* MASS BALANCE & COMMERCIAL TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'balance' && (() => {
          // Calculate mass balance values
          const feedFlow = proc.feedFlow;
          const oilFlow = proc.oilOut;
          const solidsFlow = proc.solidsOut;
          const waterFlow = proc.waterOut;
          const totalOut = oilFlow + solidsFlow + waterFlow;
          const closure = feedFlow > 0 ? (totalOut / feedFlow) * 100 : 100;
          
          // Percentages
          const oilPct = feedFlow > 0 ? (oilFlow / feedFlow) * 100 : 0;
          const solidsPct = feedFlow > 0 ? (solidsFlow / feedFlow) * 100 : 0;
          const waterPct = feedFlow > 0 ? (waterFlow / feedFlow) * 100 : 0;
          
          // Daily projections (24h)
          const dailyFeed = feedFlow * 24;
          const dailyOil = oilFlow * 24;
          const dailySolids = solidsFlow * 24;
          const dailyWater = waterFlow * 24;
          
          // Commercial calculations using costs state
          // Revenue from treatment fee ($/L × L/h = $/h)
          const treatmentRevenue = feedFlow * 1000 * costs.revenue.treatmentFee; // feedFlow in m³/h × 1000 L/m³ × $/L
          const energyCost = proc.totalPower * costs.electricity.altRate;
          const sludgeCost = solidsFlow * costs.disposal.sludgeAlt;
          const waterCost = waterFlow * costs.disposal.waterTreatmentAlt;
          const chemCost = (feedProps.demulsifierDose / 1000) * feedFlow * costs.chemicals.demulsifier +
                          (daf.coagulantDose / 1000) * proc.dafInfluentFlow * costs.chemicals.coagulant +
                          (daf.flocculantDose / 1000) * proc.dafInfluentFlow * costs.chemicals.flocculant;
          const laborCost = costs.labour.operatorRate * costs.labour.operatorsPerShift;
          const totalCosts = energyCost + sludgeCost + waterCost + chemCost + laborCost;
          const netProfit = treatmentRevenue - totalCosts;
          const margin = treatmentRevenue > 0 ? (netProfit / treatmentRevenue) * 100 : 0;
          
          // Unit economics
          const costPerM3Feed = feedFlow > 0 ? totalCosts / feedFlow : 0;
          const revenuePerM3Feed = feedFlow > 0 ? treatmentRevenue / feedFlow : 0;
          const specificEnergy = feedFlow > 0 ? proc.totalPower / feedFlow : 0;
          const sludgeCostPerLOil = oilFlow > 0 ? sludgeCost / (oilFlow * 1000) : 0;
          
          // DWER compliance check
          const waterCompliant = proc.P1_TRH <= targets.P1_TRH && proc.P1_COD <= targets.P1_COD && 
                                 proc.P1_pH >= targets.pH_min && proc.P1_pH <= targets.pH_max;
          
          return (
          <div className="space-y-4">
            {/* Mass Balance Table */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-emerald-400">📊 Mass Balance (Live)</h3>
                <div className={`px-3 py-1 rounded text-sm ${Math.abs(closure - 100) < 2 ? 'bg-green-500/20 text-green-400' : 'bg-yellow-500/20 text-yellow-400'}`}>
                  ✓ Closure: {closure.toFixed(1)}%
                </div>
              </div>
              
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-600">
                    <th className="text-left py-2 text-slate-400">Stream</th>
                    <th className="text-right py-2 text-slate-400">m³/h</th>
                    <th className="text-right py-2 text-slate-400">L/h</th>
                    <th className="text-right py-2 text-slate-400">% of Feed</th>
                    <th className="text-right py-2 text-slate-400">Daily (m³)</th>
                    <th className="text-right py-2 text-slate-400">$/h</th>
                  </tr>
                </thead>
                <tbody>
                  {/* Feed In */}
                  <tr className="border-b border-slate-700">
                    <td className="py-2 flex items-center gap-2">
                      <span className="text-red-400">🔴</span>
                      <span className="font-bold text-red-400">FEED IN</span>
                    </td>
                    <td className="text-right font-mono text-amber-300">{feedFlow.toFixed(2)}</td>
                    <td className="text-right font-mono">{(feedFlow * 1000).toFixed(0)}</td>
                    <td className="text-right font-bold text-amber-300">100.0%</td>
                    <td className="text-right font-mono">{dailyFeed.toFixed(1)}</td>
                    <td className="text-right text-green-400 font-bold">+${treatmentRevenue.toFixed(2)}</td>
                  </tr>
                  
                  {/* Stage 1 Header */}
                  <tr>
                    <td colSpan="6" className="py-2 text-xs text-slate-500 font-medium">STAGE 1: CENTRIFUGE SEPARATION</td>
                  </tr>
                  
                  {/* Oil Recovered */}
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 pl-4 flex items-center gap-2">
                      <span className="text-amber-500">🛢️</span>
                      <span className="text-amber-400">Oil Recovered</span>
                    </td>
                    <td className="text-right font-mono text-amber-300">{oilFlow.toFixed(2)}</td>
                    <td className="text-right font-mono">{(oilFlow * 1000).toFixed(1)}</td>
                    <td className="text-right text-amber-300">{oilPct.toFixed(2)}%</td>
                    <td className="text-right font-mono">{dailyOil.toFixed(2)}</td>
                    <td className="text-right text-slate-500">-</td>
                  </tr>
                  
                  {/* Sludge/Solids */}
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 pl-4 flex items-center gap-2">
                      <span className="text-orange-600">💩</span>
                      <span className="text-orange-400">Sludge/Solids</span>
                    </td>
                    <td className="text-right font-mono text-orange-300">{solidsFlow.toFixed(2)}</td>
                    <td className="text-right font-mono">{(solidsFlow * 1000).toFixed(1)}</td>
                    <td className="text-right text-orange-300">{solidsPct.toFixed(2)}%</td>
                    <td className="text-right font-mono">{dailySolids.toFixed(2)}</td>
                    <td className="text-right text-red-400">-${sludgeCost.toFixed(2)}</td>
                  </tr>
                  
                  {/* Water (pre-DAF) */}
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 pl-4 flex items-center gap-2">
                      <span className="text-blue-400">💧</span>
                      <span className="text-blue-400">Water (pre-DAF)</span>
                    </td>
                    <td className="text-right font-mono text-blue-300">{proc.dafInfluentFlow.toFixed(2)}</td>
                    <td className="text-right font-mono">{(proc.dafInfluentFlow * 1000).toFixed(0)}</td>
                    <td className="text-right text-blue-300">{(feedFlow > 0 ? (proc.dafInfluentFlow / feedFlow) * 100 : 0).toFixed(1)}%</td>
                    <td className="text-right font-mono">{(proc.dafInfluentFlow * 24).toFixed(1)}</td>
                    <td className="text-right text-slate-400">{proc.centrifugeOiW.toFixed(0)} ppm OiW</td>
                  </tr>
                  
                  {/* Stage 2 Header */}
                  <tr>
                    <td colSpan="6" className="py-2 text-xs text-slate-500 font-medium">STAGE 2: DAF POLISHING</td>
                  </tr>
                  
                  {/* Filtered Water to Pond */}
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 pl-4 flex items-center gap-2">
                      <span className="text-cyan-400">🌊</span>
                      <span className="text-cyan-400">Filtered Water (to pond)</span>
                    </td>
                    <td className="text-right font-mono text-cyan-300">{waterFlow.toFixed(2)}</td>
                    <td className="text-right font-mono">{(waterFlow * 1000).toFixed(0)}</td>
                    <td className="text-right text-cyan-300">{waterPct.toFixed(1)}%</td>
                    <td className="text-right font-mono">{dailyWater.toFixed(1)}</td>
                    <td className="text-right text-slate-400">{proc.dafEffluentOiW.toFixed(0)} ppm OiW</td>
                  </tr>
                  
                  {/* DAF Performance */}
                  <tr className="border-b border-slate-700/50 text-xs">
                    <td className="py-1 pl-8 text-slate-500">├─ Turbidity reduction</td>
                    <td colSpan="3" className="text-center text-slate-400">
                      {proc.turbidity.toFixed(1)} → {(proc.turbidity * 0.15).toFixed(1)} NTU ({proc.dafTSSRemoval.toFixed(0)}% removal)
                    </td>
                    <td className="text-right text-slate-500">ΔP: {(daf.saturatorPressure * 0.05).toFixed(2)} bar</td>
                    <td className="text-right text-slate-500">Float: {proc.dafFloatRate.toFixed(1)} kg/h</td>
                  </tr>
                  
                  <tr className="border-b border-slate-700 text-xs">
                    <td className="py-1 pl-8 text-slate-500">└─ OiW reduction</td>
                    <td colSpan="3" className="text-center text-slate-400">
                      {proc.centrifugeOiW.toFixed(0)} → {proc.dafEffluentOiW.toFixed(0)} ppm ({proc.dafOilRemoval.toFixed(0)}% removal)
                    </td>
                    <td className="text-right text-slate-500">{(totals.float).toFixed(1)} kg collected</td>
                    <td className="text-right text-slate-500">-$0.00</td>
                  </tr>
                  
                  {/* Total Out */}
                  <tr className="border-t-2 border-slate-600">
                    <td className="py-2 flex items-center gap-2">
                      <span className="text-green-400">🟢</span>
                      <span className="font-bold text-green-400">TOTAL OUT</span>
                    </td>
                    <td className="text-right font-mono font-bold text-green-300">{totalOut.toFixed(2)}</td>
                    <td className="text-right font-mono">{(totalOut * 1000).toFixed(0)}</td>
                    <td className="text-right font-bold text-green-300">{(feedFlow > 0 ? (totalOut / feedFlow) * 100 : 0).toFixed(1)}%</td>
                    <td className="text-right font-mono">{(totalOut * 24).toFixed(1)}</td>
                    <td className="text-right text-slate-500">-</td>
                  </tr>
                </tbody>
              </table>
              
              {/* KPI Summary Row */}
              <div className="mt-4 pt-4 border-t border-slate-700 grid grid-cols-5 gap-4 text-center">
                <div>
                  <div className="text-xs text-slate-400">Oil Recovery</div>
                  <div className={`text-2xl font-bold ${proc.oilEff >= 90 ? 'text-green-400' : 'text-amber-400'}`}>{proc.oilEff.toFixed(1)}%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Solids Removal</div>
                  <div className={`text-2xl font-bold ${proc.solidsEff >= 95 ? 'text-green-400' : 'text-amber-400'}`}>{proc.solidsEff.toFixed(1)}%</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Final OiW (post-DAF)</div>
                  <div className={`text-2xl font-bold ${proc.dafEffluentOiW <= 15 ? 'text-green-400' : 'text-cyan-400'}`}>{proc.dafEffluentOiW.toFixed(0)} ppm</div>
                  <div className="text-xs text-slate-500">Pre: {proc.centrifugeOiW.toFixed(0)} ppm</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Final Turbidity</div>
                  <div className="text-2xl font-bold text-blue-400">{proc.turbidity.toFixed(1)} NTU</div>
                  <div className="text-xs text-slate-500">Pre: {(proc.turbidity * 1.5).toFixed(1)} NTU</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">G-Force</div>
                  <div className="text-2xl font-bold text-purple-400">{proc.gForce.toFixed(0)} G</div>
                </div>
              </div>
            </div>
            
            {/* Hourly Operating P&L */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <h3 className="text-lg font-bold text-amber-400 mb-4">💰 Hourly Operating P&L</h3>
              
              <div className="grid grid-cols-3 gap-6">
                {/* Revenue */}
                <div>
                  <div className="text-sm font-medium text-slate-400 mb-2">REVENUE</div>
                  <div className="space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="flex items-center gap-2 text-sm">
                        <span className="text-green-500">💵</span> Treatment Fee ({(feedFlow * 1000).toFixed(0)} L/h)
                      </span>
                      <span className="text-green-400 font-bold">+${treatmentRevenue.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center pt-2 border-t border-slate-700">
                      <span className="font-medium">Total Revenue</span>
                      <span className="text-green-400 font-bold text-lg">${treatmentRevenue.toFixed(2)}/h</span>
                    </div>
                  </div>
                </div>
                
                {/* Operating Costs */}
                <div>
                  <div className="text-sm font-medium text-slate-400 mb-2">OPERATING COSTS</div>
                  <div className="space-y-1 text-sm">
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><Zap className="w-3 h-3 text-yellow-400" /> Energy ({proc.totalPower.toFixed(1)} kW)</span>
                      <span className="text-red-400">-${energyCost.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><span className="text-orange-500">💩</span> Sludge ({solidsFlow.toFixed(2)} m³/h)</span>
                      <span className="text-red-400">-${sludgeCost.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><Droplets className="w-3 h-3 text-blue-400" /> Water Treatment ({waterFlow.toFixed(2)} m³/h)</span>
                      <span className="text-red-400">-${waterCost.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><FlaskConical className="w-3 h-3 text-purple-400" /> Chemicals (active)</span>
                      <span className="text-red-400">-${chemCost.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><Wind className="w-3 h-3 text-cyan-400" /> DAF Operation</span>
                      <span className="text-red-400">-${(proc.dafPower * costs.electricity.altRate).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="flex items-center gap-2"><Users className="w-3 h-3 text-slate-400" /> Labor ({costs.labour.operatorsPerShift} op)</span>
                      <span className="text-red-400">-${laborCost.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between pt-2 border-t border-slate-700 font-medium">
                      <span>Total Costs</span>
                      <span className="text-red-400 font-bold">-${totalCosts.toFixed(2)}/h</span>
                    </div>
                  </div>
                </div>
                
                {/* Net Result */}
                <div>
                  <div className="text-sm font-medium text-slate-400 mb-2">NET RESULT</div>
                  <div className={`p-4 rounded-lg border-2 ${netProfit >= 0 ? 'bg-green-500/10 border-green-500' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="text-center">
                      <div className="text-sm text-slate-400">Net Profit</div>
                      <div className={`text-3xl font-bold ${netProfit >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                        {netProfit >= 0 ? '+' : ''}${netProfit.toFixed(2)}/h
                      </div>
                      <div className="text-sm text-slate-400">{margin.toFixed(1)}% margin</div>
                    </div>
                    <div className="mt-3 pt-3 border-t border-slate-600 grid grid-cols-2 gap-2 text-xs text-center">
                      <div>
                        <div className="text-slate-400">Per m³ Feed</div>
                        <div className="font-bold">${(feedFlow > 0 ? netProfit / feedFlow : 0).toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Daily (24h)</div>
                        <div className="font-bold">${(netProfit * 24).toFixed(0)}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Cost Structure Breakdown */}
              <div className="mt-4 pt-4 border-t border-slate-700">
                <div className="text-sm font-medium text-slate-400 mb-2">Cost Structure Breakdown</div>
                <div className="flex gap-1 h-6 rounded overflow-hidden">
                  {totalCosts > 0 && (
                    <>
                      <div className="bg-yellow-500 flex items-center justify-center text-xs text-black font-medium" style={{width: `${(energyCost / totalCosts) * 100}%`}}>
                        {((energyCost / totalCosts) * 100).toFixed(0)}%
                      </div>
                      <div className="bg-orange-500 flex items-center justify-center text-xs text-black font-medium" style={{width: `${(sludgeCost / totalCosts) * 100}%`}}>
                        {((sludgeCost / totalCosts) * 100).toFixed(0)}%
                      </div>
                      <div className="bg-blue-500 flex items-center justify-center text-xs text-white font-medium" style={{width: `${(waterCost / totalCosts) * 100}%`}}>
                        {((waterCost / totalCosts) * 100).toFixed(0)}%
                      </div>
                      <div className="bg-purple-500 flex items-center justify-center text-xs text-white font-medium" style={{width: `${(chemCost / totalCosts) * 100}%`}}>
                        {((chemCost / totalCosts) * 100).toFixed(0)}%
                      </div>
                      <div className="bg-slate-500 flex items-center justify-center text-xs text-white font-medium" style={{width: `${(laborCost / totalCosts) * 100}%`}}>
                        {((laborCost / totalCosts) * 100).toFixed(0)}%
                      </div>
                    </>
                  )}
                </div>
                <div className="flex justify-between mt-2 text-xs">
                  <span className="flex items-center gap-1"><span className="w-3 h-3 bg-yellow-500 rounded" /> Energy ${energyCost.toFixed(2)}</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 bg-orange-500 rounded" /> Sludge ${sludgeCost.toFixed(2)}</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 bg-blue-500 rounded" /> Water ${waterCost.toFixed(2)}</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 bg-purple-500 rounded" /> Chemicals ${chemCost.toFixed(2)}</span>
                  <span className="flex items-center gap-1"><span className="w-3 h-3 bg-slate-500 rounded" /> Labor ${laborCost.toFixed(2)}</span>
                </div>
              </div>
            </div>
            
            {/* Process Flow & Compliance Row */}
            <div className="grid grid-cols-2 gap-4">
              {/* Process Flow Diagram */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-bold text-slate-400 mb-3">🔄 PROCESS FLOW (Final Output Quality)</h4>
                <div className="flex items-center justify-between gap-2">
                  <div className="bg-slate-700 p-3 rounded text-center flex-1">
                    <div className="text-xs text-slate-400">FEED</div>
                    <div className="font-bold text-amber-400">{feedFlow.toFixed(1)} m³/h</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500" />
                  <div className="bg-purple-900/50 p-3 rounded text-center flex-1">
                    <div className="text-xs text-purple-400">CENTRIFUGE</div>
                    <div className="text-sm">OiW: {proc.centrifugeOiW.toFixed(0)} ppm</div>
                    <div className="text-xs text-slate-400">Turb: {(proc.turbidity * 1.5).toFixed(1)} NTU</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500" />
                  <div className="bg-cyan-900/50 p-3 rounded text-center flex-1">
                    <div className="text-xs text-cyan-400">DAF</div>
                    <div className="text-sm">OiW: {proc.dafEffluentOiW.toFixed(0)} ppm</div>
                    <div className="text-xs text-slate-400">Turb: {proc.turbidity.toFixed(1)} NTU</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-500" />
                  <div className="bg-blue-900/50 p-3 rounded text-center flex-1">
                    <div className="text-xs text-blue-400">TO POND</div>
                    <div className="font-bold text-blue-300">{waterFlow.toFixed(1)} m³/h</div>
                    <div className="text-xs text-green-400">✓ Treated</div>
                  </div>
                </div>
              </div>
              
              {/* Water Discharge Compliance */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-bold text-slate-400 mb-3">💧 WATER DISCHARGE - LICENSE COMPLIANCE</h4>
                <div className={`p-3 rounded border-2 ${waterCompliant ? 'bg-green-500/10 border-green-500' : 'bg-red-500/10 border-red-500'}`}>
                  <div className="flex items-center gap-3">
                    {waterCompliant ? (
                      <CheckCircle className="w-8 h-8 text-green-400" />
                    ) : (
                      <XCircle className="w-8 h-8 text-red-400" />
                    )}
                    <div>
                      <div className={`font-bold ${waterCompliant ? 'text-green-400' : 'text-red-400'}`}>
                        WATER DISCHARGE {waterCompliant ? 'COMPLIANT' : 'NON-COMPLIANT'}
                      </div>
                      <div className="text-xs text-slate-400">
                        Water to pond: TRH ≤500 mg/L | COD ≤500 mg/L | pH 6-9
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex gap-4 text-sm">
                    <span className={proc.P1_TRH <= targets.P1_TRH ? 'text-slate-300' : 'text-red-400'}>TRH: {proc.P1_TRH.toFixed(0)} mg/L</span>
                    <span className={proc.P1_COD <= targets.P1_COD ? 'text-slate-300' : 'text-red-400'}>COD: {proc.P1_COD.toFixed(0)} mg/L</span>
                    <span className={proc.P1_pH >= 6 && proc.P1_pH <= 9 ? 'text-slate-300' : 'text-red-400'}>pH: {proc.P1_pH.toFixed(1)}</span>
                    <span className="text-slate-300">OiW: {proc.dafEffluentOiW.toFixed(0)} ppm</span>
                    <span className="text-slate-300">Turb: {proc.turbidity.toFixed(1)} NTU</span>
                  </div>
                </div>
              </div>
            </div>
            
            {/* Unit Economics */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <h4 className="text-sm font-bold text-slate-400 mb-3">📈 Unit Economics</h4>
              <div className="grid grid-cols-4 gap-4 text-center">
                <div className="bg-slate-700/50 p-4 rounded">
                  <div className="text-xs text-slate-400">Cost per m³ Feed</div>
                  <div className="text-2xl font-bold text-red-400">${costPerM3Feed.toFixed(2)}</div>
                </div>
                <div className="bg-slate-700/50 p-4 rounded">
                  <div className="text-xs text-slate-400">Revenue per m³ Feed</div>
                  <div className="text-2xl font-bold text-green-400">${revenuePerM3Feed.toFixed(2)}</div>
                </div>
                <div className="bg-slate-700/50 p-4 rounded">
                  <div className="text-xs text-slate-400">Specific Energy</div>
                  <div className="text-2xl font-bold text-yellow-400">{specificEnergy.toFixed(1)} kWh/m³</div>
                </div>
                <div className="bg-slate-700/50 p-4 rounded">
                  <div className="text-xs text-slate-400">Sludge Cost per L Oil</div>
                  <div className="text-2xl font-bold text-orange-400">${sludgeCostPerLOil.toFixed(2)}</div>
                </div>
              </div>
            </div>
          </div>
          );
        })()}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* DWER COMPLIANCE TAB - L8332/2009/3 */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'compliance' && (
          <div className="space-y-4">
            {/* Licence Header */}
            <div className="bg-gradient-to-r from-emerald-900 to-teal-900 rounded-lg p-4 border border-emerald-600">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-emerald-300">DWER Licence L8332/2009/3</h3>
                  <p className="text-xs text-emerald-400">Karratha Liquid Waste Treatment and Waste Transfer Station</p>
                  <p className="text-xs text-slate-400 mt-1">Licence Holder: Cleanaway Co Pty Ltd | Amended: 20/08/2025 | Expiry: 29/03/2031</p>
                </div>
                <div className={`px-4 py-2 rounded-lg ${dwerCompliant ? 'bg-green-500/30 border border-green-500' : 'bg-red-500/30 border border-red-500'}`}>
                  <div className="flex items-center gap-2">
                    {dwerCompliant ? <CheckCircle className="w-6 h-6 text-green-400" /> : <AlertTriangle className="w-6 h-6 text-red-400" />}
                    <span className="text-lg font-bold">{dwerCompliant ? 'COMPLIANT' : 'EXCEEDANCE'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Two-column layout for P1 and P2 */}
            <div className="grid grid-cols-2 gap-4">
              
              {/* P1 - WWTP Outflow to Evaporation Ponds */}
              <div className="bg-slate-800 rounded-lg p-4 border border-blue-600">
                <div className="flex items-center gap-2 mb-3">
                  <Activity className="w-5 h-5 text-blue-400" />
                  <div>
                    <h4 className="font-bold text-blue-400">P1 - WWTP Outflow</h4>
                    <p className="text-xs text-slate-400">To Evaporation Ponds (Table 5)</p>
                  </div>
                </div>
                
                <div className="space-y-3">
                  {/* pH */}
                  <div className={`p-3 rounded border ${proc.P1_pH >= 6.0 && proc.P1_pH <= 9.0 ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-300">pH</span>
                      <div className="text-right">
                        <span className="text-xl font-bold">{proc.P1_pH.toFixed(1)}</span>
                        <span className="text-xs text-slate-400 ml-2">Limit: 6.0-9.0</span>
                      </div>
                    </div>
                    <div className="mt-2 h-2 bg-slate-700 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-red-500 via-green-500 to-red-500" style={{width: '100%'}} />
                      <div className="relative -mt-2 h-2">
                        <div className="absolute w-1 h-3 bg-white rounded" style={{left: `${((proc.P1_pH - 4) / 8) * 100}%`, top: '-2px'}} />
                      </div>
                    </div>
                  </div>

                  {/* TRH - Total Recoverable Hydrocarbons */}
                  <div className={`p-3 rounded border ${proc.P1_TRH <= targets.P1_TRH ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-slate-300 font-medium">TRH</span>
                        <p className="text-xs text-slate-500">Total Recoverable Hydrocarbons</p>
                      </div>
                      <div className="text-right">
                        <span className={`text-2xl font-bold ${proc.P1_TRH <= targets.P1_TRH ? 'text-green-400' : 'text-red-400'}`}>{proc.P1_TRH.toFixed(1)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                        {proc.P1_TRH <= targets.P1_TRH ? <CheckCircle className="w-4 h-4 text-green-500 inline ml-2" /> : <XCircle className="w-4 h-4 text-red-500 inline ml-2" />}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-3 bg-slate-700 rounded-full overflow-hidden">
                        <div className={`h-full ${proc.P1_TRH <= targets.P1_TRH ? 'bg-green-500' : 'bg-red-500'}`} style={{width: `${Math.min(100, (proc.P1_TRH / targets.P1_TRH) * 100)}%`}} />
                      </div>
                      <span className="text-xs text-slate-400 w-20">≤{targets.P1_TRH} mg/L</span>
                    </div>
                  </div>

                  {/* COD */}
                  <div className={`p-3 rounded border ${proc.P1_COD <= targets.P1_COD ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-slate-300 font-medium">COD</span>
                        <p className="text-xs text-slate-500">Chemical Oxygen Demand</p>
                      </div>
                      <div className="text-right">
                        <span className={`text-xl font-bold ${proc.P1_COD <= targets.P1_COD ? 'text-green-400' : 'text-red-400'}`}>{proc.P1_COD.toFixed(0)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-700 rounded-full overflow-hidden">
                        <div className={`h-full ${proc.P1_COD <= targets.P1_COD ? 'bg-cyan-500' : 'bg-red-500'}`} style={{width: `${Math.min(100, (proc.P1_COD / targets.P1_COD) * 100)}%`}} />
                      </div>
                      <span className="text-xs text-slate-400 w-20">≤{targets.P1_COD} mg/L</span>
                    </div>
                  </div>

                  {/* BTEX */}
                  <div className={`p-3 rounded border ${proc.P1_BTEX <= targets.P1_BTEX ? 'bg-green-500/10 border-green-500/50' : 'bg-yellow-500/10 border-yellow-500'}`}>
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-slate-300 font-medium">BTEX</span>
                        <p className="text-xs text-slate-500">Benzene, Toluene, Ethylbenzene, Xylene</p>
                      </div>
                      <div className="text-right">
                        <span className="text-xl font-bold">{proc.P1_BTEX.toFixed(2)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-700 rounded-full overflow-hidden">
                        <div className="h-full bg-purple-500" style={{width: `${Math.min(100, (proc.P1_BTEX / targets.P1_BTEX) * 100)}%`}} />
                      </div>
                      <span className="text-xs text-slate-400 w-20">≤{targets.P1_BTEX} mg/L</span>
                    </div>
                  </div>

                  {/* Sulphate */}
                  <div className="p-3 rounded border bg-slate-700/50 border-slate-600">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-300">Sulphate (SO₄)</span>
                      <div className="text-right">
                        <span className="text-lg font-bold">{proc.P1_sulphate.toFixed(0)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* P2 - Treated Wastewater for Dust Suppression */}
              <div className="bg-slate-800 rounded-lg p-4 border border-amber-600">
                <div className="flex items-center gap-2 mb-3">
                  <Droplets className="w-5 h-5 text-amber-400" />
                  <div>
                    <h4 className="font-bold text-amber-400">P2 - Dust Suppression Water</h4>
                    <p className="text-xs text-slate-400">From Holding Tanks (Table 5)</p>
                  </div>
                </div>
                
                <div className="space-y-3">
                  {/* pH */}
                  <div className={`p-3 rounded border ${proc.P2_pH >= 6.0 && proc.P2_pH <= 9.0 ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-300">pH</span>
                      <div className="text-right">
                        <span className="text-xl font-bold">{proc.P2_pH.toFixed(1)}</span>
                        <span className="text-xs text-slate-400 ml-2">Limit: 6.0-9.0</span>
                      </div>
                    </div>
                  </div>

                  {/* TRH - Stricter limit for land application */}
                  <div className={`p-3 rounded border ${proc.P2_TRH <= targets.P2_TRH ? 'bg-green-500/10 border-green-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-slate-300 font-medium">TRH</span>
                        <p className="text-xs text-slate-500">Total Recoverable Hydrocarbons</p>
                        <p className="text-xs text-amber-400">⚠️ Stricter limit for land application</p>
                      </div>
                      <div className="text-right">
                        <span className={`text-2xl font-bold ${proc.P2_TRH <= targets.P2_TRH ? 'text-green-400' : 'text-red-400'}`}>{proc.P2_TRH.toFixed(1)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                        {proc.P2_TRH <= targets.P2_TRH ? <CheckCircle className="w-4 h-4 text-green-500 inline ml-2" /> : <XCircle className="w-4 h-4 text-red-500 inline ml-2" />}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-3 bg-slate-700 rounded-full overflow-hidden">
                        <div className={`h-full ${proc.P2_TRH <= targets.P2_TRH ? 'bg-green-500' : 'bg-red-500'}`} style={{width: `${Math.min(100, (proc.P2_TRH / targets.P2_TRH) * 100)}%`}} />
                      </div>
                      <span className="text-xs text-slate-400 w-20">≤{targets.P2_TRH} mg/L</span>
                    </div>
                  </div>

                  {/* TDS */}
                  <div className={`p-3 rounded border ${proc.P2_TDS <= targets.P2_TDS ? 'bg-green-500/10 border-green-500/50' : 'bg-yellow-500/10 border-yellow-500'}`}>
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-slate-300 font-medium">TDS</span>
                        <p className="text-xs text-slate-500">Total Dissolved Solids</p>
                      </div>
                      <div className="text-right">
                        <span className="text-xl font-bold">{proc.P2_TDS.toFixed(0)}</span>
                        <span className="text-sm text-slate-400 ml-1">mg/L</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-700 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500" style={{width: `${Math.min(100, (proc.P2_TDS / targets.P2_TDS) * 100)}%`}} />
                      </div>
                      <span className="text-xs text-slate-400 w-20">≤{targets.P2_TDS} mg/L</span>
                    </div>
                  </div>
                </div>

                {/* Sampling Reminder */}
                <div className="mt-4 p-3 bg-slate-700/50 rounded border border-slate-600">
                  <div className="flex items-center gap-2 text-xs">
                    <Clipboard className="w-4 h-4 text-cyan-400" />
                    <span className="text-slate-300">Monthly sampling required per Condition 15</span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">Samples: ≥15 days apart | NATA accredited lab</p>
                </div>
              </div>
            </div>

            {/* Evaporation Ponds Section */}
            <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
              <div className="flex items-center gap-2 mb-3">
                <Database className="w-5 h-5 text-blue-400" />
                <h4 className="font-bold text-slate-300">Evaporation Ponds (Table 3 - HDPE Lined)</h4>
                <span className="text-xs text-slate-500 ml-2">Condition 6: Minimum 500mm freeboard required</span>
              </div>
              
              <div className="grid grid-cols-4 gap-3">
                {evapPonds.map((pond, idx) => (
                  <div key={pond.id} className={`p-3 rounded border ${pond.freeboard >= 500 ? 'bg-blue-500/10 border-blue-500/50' : 'bg-red-500/10 border-red-500'}`}>
                    <div className="flex justify-between items-center mb-2">
                      <span className="font-bold text-blue-400">{pond.id}</span>
                      {idx === 3 && <span className="text-xs bg-emerald-500/30 text-emerald-400 px-1 rounded">NEW Aug 2025</span>}
                    </div>
                    {/* Visual pond representation */}
                    <div className="relative h-20 bg-slate-700 rounded border border-slate-600 overflow-hidden mb-2">
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-blue-700 to-blue-500 transition-all" style={{height: `${pond.level}%`}} />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-lg font-bold text-white drop-shadow">{pond.level}%</span>
                      </div>
                      {/* Freeboard indicator */}
                      <div className="absolute top-0 left-0 right-0 border-b-2 border-dashed border-yellow-500" style={{top: `${100 - pond.level}%`}} />
                    </div>
                    <div className="text-xs space-y-1">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Capacity</span>
                        <span>{pond.capacity.toLocaleString()} kL</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Freeboard</span>
                        <span className={pond.freeboard >= 500 ? 'text-green-400' : 'text-red-400'}>{pond.freeboard} mm</span>
                      </div>
                      {pond.freeboard < 500 && (
                        <div className="text-red-400 text-xs flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3" /> Below 500mm!
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 text-xs text-slate-500">
                Total Pond Capacity: {evapPonds.reduce((sum, p) => sum + p.capacity, 0).toLocaleString()} kL | 
                Current Volume: {evapPonds.reduce((sum, p) => sum + (p.capacity * p.level / 100), 0).toFixed(0)} kL
              </div>
            </div>

            {/* Annual Throughput Tracking */}
            <div className="grid grid-cols-2 gap-4">
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-bold text-slate-300 mb-3">Annual Throughput (Cat 61)</h4>
                <div className="text-3xl font-bold text-cyan-400">{compliance.annualThroughput.toLocaleString()}</div>
                <div className="text-xs text-slate-400">tonnes processed YTD</div>
                <div className="mt-2 h-4 bg-slate-700 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-cyan-500 to-blue-500" style={{width: `${(compliance.annualThroughput / compliance.annualLimit) * 100}%`}} />
                </div>
                <div className="flex justify-between text-xs mt-1">
                  <span className="text-slate-400">0</span>
                  <span className={compliance.annualThroughput > compliance.annualLimit * 0.9 ? 'text-yellow-400' : 'text-slate-400'}>
                    Limit: {compliance.annualLimit.toLocaleString()} t/yr
                  </span>
                </div>
              </div>

              <div className="bg-slate-800 rounded-lg p-4 border border-slate-700">
                <h4 className="text-sm font-bold text-slate-300 mb-3">Compliance Summary</h4>
                <div className="space-y-2">
                  <div className={`flex justify-between items-center p-2 rounded ${proc.P1_TRH <= targets.P1_TRH ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                    <span className="text-xs">P1 TRH ≤500 mg/L</span>
                    {proc.P1_TRH <= targets.P1_TRH ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}
                  </div>
                  <div className={`flex justify-between items-center p-2 rounded ${proc.P2_TRH <= targets.P2_TRH ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                    <span className="text-xs">P2 TRH ≤10 mg/L</span>
                    {proc.P2_TRH <= targets.P2_TRH ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}
                  </div>
                  <div className={`flex justify-between items-center p-2 rounded ${proc.P1_COD <= targets.P1_COD ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                    <span className="text-xs">P1 COD ≤500 mg/L</span>
                    {proc.P1_COD <= targets.P1_COD ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}
                  </div>
                  <div className={`flex justify-between items-center p-2 rounded ${evapPonds.every(p => p.freeboard >= 500) ? 'bg-green-500/10' : 'bg-red-500/10'}`}>
                    <span className="text-xs">Pond Freeboard ≥500mm</span>
                    {evapPonds.every(p => p.freeboard >= 500) ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}
                  </div>
                  <div className={`flex justify-between items-center p-2 rounded ${compliance.aacr_submitted ? 'bg-green-500/10' : 'bg-yellow-500/10'}`}>
                    <span className="text-xs">AACR Submitted</span>
                    {compliance.aacr_submitted ? <CheckCircle className="w-4 h-4 text-green-500" /> : <AlertTriangle className="w-4 h-4 text-yellow-500" />}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* CONFIG / VARIABLES TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'config' && (
          <div className="space-y-4">
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-800 to-slate-700 rounded-lg p-4 border border-slate-600">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-lg font-bold text-cyan-400">⚙️ Cost Variables & Configuration</h3>
                  <p className="text-xs text-slate-400">Edit operating costs, revenue rates, and maintenance parameters</p>
                </div>
                <button 
                  onClick={() => setCosts(INITIAL_COSTS)} 
                  className="px-3 py-1 bg-slate-600 hover:bg-slate-500 rounded text-xs flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Reset Defaults
                </button>
              </div>
            </div>

            {/* Two column layout */}
            <div className="grid grid-cols-2 gap-4">
              
              {/* 4.1 Electricity Costs */}
              <div className="bg-slate-800 rounded-lg p-4 border border-yellow-600">
                <h4 className="font-bold text-yellow-400 mb-3 flex items-center gap-2">
                  <Zap className="w-4 h-4" /> 4.1 Electricity Costs
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Variable</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Base Rate</td>
                      <td className="text-right">
                        <input type="number" step="0.01" value={costs.electricity.baseRate}
                          onChange={e => setCosts({...costs, electricity: {...costs.electricity, baseRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-yellow-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kWh</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Peak Rate <span className="text-xs text-slate-500">(14:00-20:00)</span></td>
                      <td className="text-right">
                        <input type="number" step="0.01" value={costs.electricity.peakRate}
                          onChange={e => setCosts({...costs, electricity: {...costs.electricity, peakRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-yellow-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kWh</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Alt Rate <span className="text-xs text-slate-500">(default)</span></td>
                      <td className="text-right">
                        <input type="number" step="0.01" value={costs.electricity.altRate}
                          onChange={e => setCosts({...costs, electricity: {...costs.electricity, altRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kWh</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-300">Engineering Rate <span className="text-xs text-slate-500">(WA comm.)</span></td>
                      <td className="text-right">
                        <input type="number" step="0.01" value={costs.electricity.engineeringRate}
                          onChange={e => setCosts({...costs, electricity: {...costs.electricity, engineeringRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-yellow-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kWh</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 4.2 Chemical Costs */}
              <div className="bg-slate-800 rounded-lg p-4 border border-purple-600">
                <h4 className="font-bold text-purple-400 mb-3 flex items-center gap-2">
                  <FlaskConical className="w-4 h-4" /> 4.2 Chemical Costs
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Chemical</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Demulsifier</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.demulsifier}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, demulsifier: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/L</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Flocculant</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.flocculant}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, flocculant: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kg</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Coagulant</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.coagulant}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, coagulant: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kg</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Acid</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.acid}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, acid: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/L</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Caustic</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.caustic}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, caustic: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/L</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-300">Generic</td>
                      <td className="text-right">
                        <input type="number" step="0.10" value={costs.chemicals.generic}
                          onChange={e => setCosts({...costs, chemicals: {...costs.chemicals, generic: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-purple-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/kg</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 4.3 Disposal & Waste Costs */}
              <div className="bg-slate-800 rounded-lg p-4 border border-orange-600">
                <h4 className="font-bold text-orange-400 mb-3 flex items-center gap-2">
                  <span>🗑️</span> 4.3 Disposal & Waste Costs
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Category</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Sludge (Primary)</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.disposal.sludgePrimary}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, sludgePrimary: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-orange-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Sludge (Alternative)</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.disposal.sludgeAlt}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, sludgeAlt: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Sludge (Engineering)</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.disposal.sludgeEngineering}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, sludgeEngineering: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-orange-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Oily Waste</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.disposal.oilyWaste}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, oilyWaste: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-orange-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Water Treatment</td>
                      <td className="text-right">
                        <input type="number" step="0.50" value={costs.disposal.waterTreatment}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, waterTreatment: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-orange-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Water Treatment (Alt)</td>
                      <td className="text-right">
                        <input type="number" step="0.50" value={costs.disposal.waterTreatmentAlt}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, waterTreatmentAlt: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-300">Pond Disposal</td>
                      <td className="text-right">
                        <input type="number" step="0.50" value={costs.disposal.pondDisposal}
                          onChange={e => setCosts({...costs, disposal: {...costs.disposal, pondDisposal: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-orange-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/m³</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 4.4 Labour Costs */}
              <div className="bg-slate-800 rounded-lg p-4 border border-blue-600">
                <h4 className="font-bold text-blue-400 mb-3 flex items-center gap-2">
                  <Users className="w-4 h-4" /> 4.4 Labour Costs
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Category</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Operator Rate</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.labour.operatorRate}
                          onChange={e => setCosts({...costs, labour: {...costs.labour, operatorRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/hr</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Maintenance Rate</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.labour.maintenanceRate}
                          onChange={e => setCosts({...costs, labour: {...costs.labour, maintenanceRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-blue-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/hr</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Alt Labour Rate</td>
                      <td className="text-right">
                        <input type="number" step="5" value={costs.labour.altLabourRate}
                          onChange={e => setCosts({...costs, labour: {...costs.labour, altLabourRate: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-blue-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/hr</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Operators/Shift</td>
                      <td className="text-right">
                        <input type="number" step="1" min="1" max="10" value={costs.labour.operatorsPerShift}
                          onChange={e => setCosts({...costs, labour: {...costs.labour, operatorsPerShift: parseInt(e.target.value) || 1}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">count</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-300">Daily Hours</td>
                      <td className="text-right">
                        <input type="number" step="1" min="1" max="24" value={costs.labour.dailyHours}
                          onChange={e => setCosts({...costs, labour: {...costs.labour, dailyHours: parseInt(e.target.value) || 1}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-blue-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">hrs/day</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* 4.5 Revenue & Product Value */}
              <div className="bg-slate-800 rounded-lg p-4 border border-green-600">
                <h4 className="font-bold text-green-400 mb-3 flex items-center gap-2">
                  <DollarSign className="w-4 h-4" /> 4.5 Revenue & Product Value
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Category</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-2 text-slate-300">Treatment Fee (gate fee)</td>
                      <td className="text-right">
                        <input type="number" step="0.01" value={costs.revenue.treatmentFee}
                          onChange={e => setCosts({...costs, revenue: {...costs.revenue, treatmentFee: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-green-300 font-bold" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/L</td>
                    </tr>
                  </tbody>
                </table>
                <p className="text-xs text-slate-500 mt-2">Gate fee charged per litre of incoming waste received</p>
              </div>

              {/* 4.8 Maintenance Costs */}
              <div className="bg-slate-800 rounded-lg p-4 border border-slate-600">
                <h4 className="font-bold text-slate-400 mb-3 flex items-center gap-2">
                  <Settings2 className="w-4 h-4" /> 4.8 Maintenance Costs
                </h4>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-600 text-xs text-slate-400">
                      <th className="text-left py-1">Category</th>
                      <th className="text-right py-1">Value</th>
                      <th className="text-right py-1">Units</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Maintenance Factor</td>
                      <td className="text-right">
                        <input type="number" step="0.005" value={costs.maintenance.maintenanceFactor}
                          onChange={e => setCosts({...costs, maintenance: {...costs.maintenance, maintenanceFactor: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">%/year</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Hourly Allowance</td>
                      <td className="text-right">
                        <input type="number" step="1" value={costs.maintenance.hourlyAllowance}
                          onChange={e => setCosts({...costs, maintenance: {...costs.maintenance, hourlyAllowance: parseFloat(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">$/hr</td>
                    </tr>
                    <tr className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300">Quarterly Interval</td>
                      <td className="text-right">
                        <input type="number" step="24" value={costs.maintenance.quarterlyInterval}
                          onChange={e => setCosts({...costs, maintenance: {...costs.maintenance, quarterlyInterval: parseInt(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">hours</td>
                    </tr>
                    <tr>
                      <td className="py-2 text-slate-300">Annual Interval</td>
                      <td className="text-right">
                        <input type="number" step="24" value={costs.maintenance.annualInterval}
                          onChange={e => setCosts({...costs, maintenance: {...costs.maintenance, annualInterval: parseInt(e.target.value) || 0}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-300" />
                      </td>
                      <td className="text-right text-xs text-slate-500">hours</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* 4.6 Feedstock-Specific Oil Values */}
            <div className="bg-slate-800 rounded-lg p-4 border border-amber-600">
              <h4 className="font-bold text-amber-400 mb-3 flex items-center gap-2">
                <span>🛢️</span> 4.6 Feedstock-Specific Oil Values
              </h4>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-600 text-xs text-slate-400">
                    <th className="text-left py-1">Feedstock Type</th>
                    <th className="text-right py-1">Oil Value ($/m³)</th>
                    <th className="text-right py-1">Oil Content (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(costs.feedstockOilValues).map(([key, val]) => (
                    <tr key={key} className="border-b border-slate-700/50">
                      <td className="py-2 text-slate-300 capitalize">{key.replace(/([A-Z])/g, ' $1').trim()}</td>
                      <td className="text-right">
                        <input type="number" step="10" value={val.oilValue}
                          onChange={e => setCosts({...costs, feedstockOilValues: {...costs.feedstockOilValues, [key]: {...val, oilValue: parseFloat(e.target.value) || 0}}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-amber-300" />
                      </td>
                      <td className="text-right">
                        <input type="number" step="0.5" value={val.oilContent}
                          onChange={e => setCosts({...costs, feedstockOilValues: {...costs.feedstockOilValues, [key]: {...val, oilContent: parseFloat(e.target.value) || 0}}})}
                          className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-amber-300" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 4.7 Transport Costs */}
            <div className="bg-slate-800 rounded-lg p-4 border border-cyan-600">
              <h4 className="font-bold text-cyan-400 mb-3 flex items-center gap-2">
                <span>🚚</span> 4.7 Transport Costs
              </h4>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-600 text-xs text-slate-400">
                    <th className="text-left py-1">Destination</th>
                    <th className="text-right py-1">Cost ($/m³)</th>
                    <th className="text-right py-1">Distance (km)</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 text-slate-300">Kalgoorlie</td>
                    <td className="text-right">
                      <input type="number" step="10" value={costs.transport.kalgoorlie.cost}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, kalgoorlie: {...costs.transport.kalgoorlie, cost: parseFloat(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300" />
                    </td>
                    <td className="text-right">
                      <input type="number" step="50" value={costs.transport.kalgoorlie.distance}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, kalgoorlie: {...costs.transport.kalgoorlie, distance: parseInt(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-400" />
                    </td>
                  </tr>
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 text-slate-300">Perth (Kwinana)</td>
                    <td className="text-right">
                      <input type="number" step="10" value={costs.transport.perth.cost}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, perth: {...costs.transport.perth, cost: parseFloat(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300" />
                    </td>
                    <td className="text-right">
                      <input type="number" step="50" value={costs.transport.perth.distance}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, perth: {...costs.transport.perth, distance: parseInt(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-400" />
                    </td>
                  </tr>
                  <tr className="border-b border-slate-700/50">
                    <td className="py-2 text-slate-300">Local Processing</td>
                    <td className="text-right">
                      <input type="number" step="5" value={costs.transport.local.cost}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, local: {...costs.transport.local, cost: parseFloat(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300" />
                    </td>
                    <td className="text-right">
                      <input type="number" step="10" value={costs.transport.local.distance}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, local: {...costs.transport.local, distance: parseInt(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-400" />
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 text-slate-300">Port Hedland</td>
                    <td className="text-right">
                      <input type="number" step="10" value={costs.transport.portHedland.cost}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, portHedland: {...costs.transport.portHedland, cost: parseFloat(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-cyan-300" />
                    </td>
                    <td className="text-right">
                      <input type="number" step="10" value={costs.transport.portHedland.distance}
                        onChange={e => setCosts({...costs, transport: {...costs.transport, portHedland: {...costs.transport.portHedland, distance: parseInt(e.target.value) || 0}}})}
                        className="w-20 bg-slate-700 rounded px-2 py-1 text-right text-slate-400" />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Active Values Summary */}
            <div className="bg-slate-800/50 rounded-lg p-4 border border-slate-600">
              <h4 className="text-sm font-bold text-slate-400 mb-3">Currently Active Values (used in P&L calculations)</h4>
              <div className="grid grid-cols-4 gap-4 text-sm">
                <div className="bg-slate-700/50 p-3 rounded">
                  <div className="text-xs text-slate-400">Energy Rate</div>
                  <div className="text-xl font-bold text-yellow-400">${costs.electricity.altRate}/kWh</div>
                </div>
                <div className="bg-slate-700/50 p-3 rounded">
                  <div className="text-xs text-slate-400">Sludge Disposal</div>
                  <div className="text-xl font-bold text-orange-400">${costs.disposal.sludgeAlt}/m³</div>
                </div>
                <div className="bg-slate-700/50 p-3 rounded">
                  <div className="text-xs text-slate-400">Water Treatment</div>
                  <div className="text-xl font-bold text-blue-400">${costs.disposal.waterTreatmentAlt}/m³</div>
                </div>
                <div className="bg-slate-700/50 p-3 rounded">
                  <div className="text-xs text-slate-400">Treatment Fee</div>
                  <div className="text-xl font-bold text-green-400">${costs.revenue.treatmentFee}/L</div>
                </div>
              </div>
              <p className="text-xs text-slate-500 mt-2">Values highlighted in cyan are used for Balance/P&L tab calculations. Edit above and changes apply immediately.</p>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* TRENDS TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'trends' && (
          <div className="space-y-3">
            <div className="bg-slate-800 rounded p-3 border border-slate-700">
              <h4 className="text-xs text-slate-400 mb-2">Water Quality Through Process</h4>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                    <XAxis dataKey="time" tickFormatter={formatTime} stroke="#9CA3AF" tick={{ fontSize: 9 }} />
                    <YAxis stroke="#9CA3AF" tick={{ fontSize: 9 }} />
                    <Tooltip contentStyle={{ backgroundColor: '#1F2937', border: '1px solid #374151', fontSize: 10 }} labelFormatter={formatTime} />
                    <ReferenceLine y={500} stroke="#EF4444" strokeDasharray="3 3" label={{ value: 'Cent Limit', fill: '#EF4444', fontSize: 9 }} />
                    <ReferenceLine y={15} stroke="#22C55E" strokeDasharray="3 3" label={{ value: 'DAF Target', fill: '#22C55E', fontSize: 9 }} />
                    <Line type="monotone" dataKey="centrifugeOiW" stroke="#A855F7" dot={false} name="Centrifuge OiW" strokeWidth={2} />
                    <Line type="monotone" dataKey="dafEffluent" stroke="#06B6D4" dot={false} name="DAF Effluent" strokeWidth={2} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-800 rounded p-3 border border-slate-700">
                <h4 className="text-xs text-slate-400 mb-2">Oil Recovery & Torque</h4>
                <div className="h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                      <XAxis dataKey="time" tickFormatter={formatTime} stroke="#9CA3AF" tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="left" domain={[0, 100]} stroke="#F59E0B" tick={{ fontSize: 9 }} />
                      <YAxis yAxisId="right" orientation="right" domain={[0, 800]} stroke="#A855F7" tick={{ fontSize: 9 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#1F2937', border: '1px solid #374151', fontSize: 10 }} />
                      <Line yAxisId="left" type="monotone" dataKey="oilEff" stroke="#F59E0B" dot={false} name="Oil Eff %" />
                      <Line yAxisId="right" type="monotone" dataKey="scrollTorque" stroke="#A855F7" dot={false} name="Torque Nm" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="bg-slate-800 rounded p-3 border border-slate-700">
                <h4 className="text-xs text-slate-400 mb-2">Cake Moisture</h4>
                <div className="h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={trendData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                      <XAxis dataKey="time" tickFormatter={formatTime} stroke="#9CA3AF" tick={{ fontSize: 9 }} />
                      <YAxis domain={[0, 50]} stroke="#10B981" tick={{ fontSize: 9 }} />
                      <Tooltip contentStyle={{ backgroundColor: '#1F2937', border: '1px solid #374151', fontSize: 10 }} />
                      <ReferenceLine y={20} stroke="#EF4444" strokeDasharray="3 3" />
                      <Line type="monotone" dataKey="cakeMoisture" stroke="#10B981" dot={false} name="Cake %" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* REPORTS TAB */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        {activeTab === 'reports' && (
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-slate-800 rounded p-3 border border-slate-700">
              <h4 className="text-xs text-slate-400 mb-2">Run Summary</h4>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between border-b border-slate-700 pb-1"><span>Run Time</span><span className="font-mono">{formatTime(totals.runTime)}</span></div>
                <div className="flex justify-between"><span>Feed Processed</span><span className="text-blue-400 font-bold">{totals.feed.toFixed(1)} m³</span></div>
                <div className="flex justify-between"><span>Oil Recovered</span><span className="text-amber-400 font-bold">{totals.oil.toFixed(2)} m³</span></div>
                <div className="flex justify-between"><span>Water to Pond</span><span className="text-blue-400">{totals.water.toFixed(1)} m³</span></div>
                <div className="flex justify-between"><span>Solids Removed</span><span className="text-slate-400">{totals.solids.toFixed(2)} m³</span></div>
                <div className="flex justify-between"><span>DAF Float</span><span className="text-orange-400">{totals.float.toFixed(1)} kg</span></div>
                <div className="flex justify-between border-t border-slate-700 pt-1"><span>Energy Used</span><span className="text-yellow-400">{totals.energy.toFixed(0)} kWh</span></div>
                <div className="flex justify-between"><span>Specific Energy</span><span>{totals.feed > 0 ? (totals.energy / totals.feed).toFixed(2) : '0'} kWh/m³</span></div>
              </div>
            </div>

            <div className="bg-slate-800 rounded p-3 border border-slate-700">
              <h4 className="text-xs text-slate-400 mb-2">Guarantee Compliance</h4>
              <div className="space-y-2">
                <div className={`p-2 rounded border ${proc.oilEff >= 95 ? 'bg-green-500/20 border-green-500' : 'bg-red-500/20 border-red-500'}`}>
                  <div className="flex justify-between text-xs"><span>Oil Recovery ≥95%</span>{proc.oilEff >= 95 ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}</div>
                  <div className="text-lg font-bold">{proc.oilEff.toFixed(1)}%</div>
                </div>
                <div className={`p-2 rounded border ${proc.dafEffluentOiW <= targets.dafEffluent ? 'bg-green-500/20 border-green-500' : 'bg-yellow-500/20 border-yellow-500'}`}>
                  <div className="flex justify-between text-xs"><span>DAF Effluent ≤{targets.dafEffluent} mg/L</span>{proc.dafEffluentOiW <= targets.dafEffluent ? <CheckCircle className="w-4 h-4 text-green-500" /> : <AlertTriangle className="w-4 h-4 text-yellow-500" />}</div>
                  <div className="text-lg font-bold">{proc.dafEffluentOiW.toFixed(0)} mg/L</div>
                </div>
                <div className={`p-2 rounded border ${proc.cakeMoisture <= 20 ? 'bg-green-500/20 border-green-500' : 'bg-red-500/20 border-red-500'}`}>
                  <div className="flex justify-between text-xs"><span>Cake Moisture ≤20%</span>{proc.cakeMoisture <= 20 ? <CheckCircle className="w-4 h-4 text-green-500" /> : <XCircle className="w-4 h-4 text-red-500" />}</div>
                  <div className="text-lg font-bold">{proc.cakeMoisture.toFixed(1)}%</div>
                </div>
              </div>
            </div>

            <div className="col-span-2 bg-slate-800 rounded p-3 border border-slate-700">
              <h4 className="text-xs text-slate-400 mb-2">Event Log</h4>
              <div className="h-32 overflow-y-auto space-y-0.5 font-mono text-[10px]">
                {reportEvents.length === 0 ? (
                  <div className="text-slate-500 text-center py-4">No events</div>
                ) : (
                  reportEvents.slice().reverse().map((e, i) => (
                    <div key={i} className={`flex gap-2 p-1 rounded ${e.type === 'TRIP' ? 'bg-red-500/20' : e.type === 'BATCH' ? 'bg-cyan-500/20' : 'bg-slate-700/30'}`}>
                      <span className="text-slate-500 w-16">{formatTime(e.time)}</span>
                      <span className={`w-12 ${e.type === 'TRIP' ? 'text-red-400' : e.type === 'BATCH' ? 'text-cyan-400' : 'text-slate-400'}`}>{e.type}</span>
                      <span className="text-slate-300">{e.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
