export const ML_TOPICS = [
  {
    id: 'overfitting-bias-variance',
    name: 'Overfitting and the Bias-Variance Tradeoff',
    area: 'Core ML',
    short: 'Why models memorize training data and how to prevent it.',
    summary: 'A model overfits when it learns noise in the training data and then performs worse on new data. It underfits when it is too simple to capture the real pattern. Good modeling balances the two.',
    visuals: [
      { type: 'compare', cap: 'Three fits to the same data', left: { title: 'Underfit (high bias)', items: ['Model too simple', 'Poor on training data and on new data', 'Fix: richer model, better features'] }, right: { title: 'Overfit (high variance)', items: ['Model too flexible', 'Great on training data, poor on new data', 'Fix: more data, regularization, simpler model'] } },
      { type: 'flow', cap: 'Reading a learning curve', steps: [
        { t: 'Train error low', s: 'model fits training set' },
        { t: 'Validation error high', s: 'large gap between the two' },
        { t: 'Diagnosis', s: 'overfitting' },
        { t: 'Respond', s: 'regularize, add data, simplify' },
      ] },
    ],
    ideas: [
      'Expected error decomposes into bias squared, variance and irreducible noise.',
      'Detect overfitting by comparing training and validation performance, never by training performance alone.',
      'Regularization tools: L2 and L1 penalties, dropout, early stopping, data augmentation, simpler architecture.',
      'Cross-validation gives a more reliable estimate than a single split, especially on small datasets.',
    ],
    usedWhen: [
      'Diagnosing why a model works in the notebook but fails in production.',
      'Deciding whether to collect more data or change the model.',
    ],
    qa: [
      { q: 'How do I detect overfitting?', a: 'Training performance is much better than validation performance, and validation error stops improving or rises while training error keeps falling.' },
      { q: 'How do I reduce overfitting?', a: 'Get more or more varied data, add regularization (L1, L2, dropout), use early stopping, augment data, reduce model capacity or use cross-validation to tune settings.' },
      { q: 'What is the bias-variance tradeoff?', a: 'Simpler models have higher bias and lower variance. Flexible models have lower bias and higher variance. The best model minimizes the sum of the two for the data you have.' },
    ],
    pitfalls: [
      'Tuning hyperparameters on the test set.',
      'Judging a model by training accuracy.',
    ],
  },
  {
    id: 'train-eval-metrics',
    name: 'Data Splits and Evaluation Metrics',
    area: 'Core ML',
    short: 'Train, validation and test sets, leakage, precision, recall.',
    summary: 'Honest evaluation requires data the model never trained on, and a metric that matches the real cost of mistakes. Accuracy alone is often misleading.',
    visuals: [
      { type: 'flow', cap: 'Standard data split', steps: [
        { t: 'Training set', s: 'fit model parameters' },
        { t: 'Validation set', s: 'tune and compare models' },
        { t: 'Test set', s: 'final unbiased estimate, used once' },
      ] },
      { type: 'compare', cap: 'Confusion matrix terms for a classifier', left: { title: 'Predicted positive', items: ['True positive (TP): correct alarm', 'False positive (FP): false alarm'] }, right: { title: 'Predicted negative', items: ['False negative (FN): missed case', 'True negative (TN): correct silence'] } },
    ],
    ideas: [
      'Precision = TP / (TP + FP): of the items flagged, how many were right. Recall = TP / (TP + FN): of the real positives, how many were found. F1 is their harmonic mean.',
      'ROC-AUC measures ranking quality across thresholds. Precision-recall AUC is more informative on heavily imbalanced data.',
      'Regression metrics: MAE (average absolute error), RMSE (penalizes large errors) and R squared.',
      'Data leakage is when information from outside the training data leaks into it, giving unrealistically good results.',
      'For time series, split by time, never randomly.',
    ],
    usedWhen: [
      'Comparing models and choosing thresholds.',
      'Reporting results to stakeholders.',
    ],
    qa: [
      { q: 'When is accuracy misleading?', a: 'With imbalanced classes. If 99 percent of cases are negative, a model that always predicts negative has 99 percent accuracy and is useless.' },
      { q: 'Precision or recall?', a: 'Prioritize recall when missing a positive is costly, for example disease screening. Prioritize precision when false alarms are costly, for example automatically blocking accounts.' },
      { q: 'What is data leakage and how do I avoid it?', a: 'Using information at training time that would not exist at prediction time: fitting a scaler on all data before splitting, features derived from the target, or future data in a time series. Split first, fit preprocessing on the training portion only, and review features for target proxies.' },
    ],
    pitfalls: [
      'Peeking at the test set repeatedly.',
      'Duplicate or near-duplicate rows across train and test.',
    ],
  },
  {
    id: 'gradient-descent',
    name: 'Gradient Descent and Optimizers',
    area: 'Core ML',
    short: 'How models learn by following the gradient of the loss.',
    summary: 'Gradient descent trains a model by repeatedly nudging its parameters in the direction that reduces the loss. The gradient tells you which direction is uphill, so you step the opposite way.',
    visuals: [
      { type: 'flow', cap: 'One training iteration', steps: [
        { t: 'Forward pass', s: 'predict on a mini-batch' },
        { t: 'Loss', s: 'measure the error' },
        { t: 'Gradient', s: 'dLoss / dWeights' },
        { t: 'Update', s: 'w = w - lr * gradient' },
        { t: 'Repeat', s: 'until validation stops improving' },
      ] },
      { type: 'compare', cap: 'Learning rate', left: { title: 'Too high', items: ['Steps overshoot the minimum', 'Loss oscillates or diverges'] }, right: { title: 'Too low', items: ['Tiny steps, very slow training', 'May stall in flat regions'] } },
    ],
    ideas: [
      'Batch gradient descent uses all data per step. Stochastic uses one example. Mini-batch uses a small group and is the standard compromise.',
      'Momentum smooths updates by accumulating past gradients.',
      'Adam keeps running averages of the gradient and its square to give each parameter its own adaptive step size, and is a common default.',
      'Learning rate schedules (warmup, decay) often matter more than the choice of optimizer.',
      'Scaling input features helps optimization converge faster.',
    ],
    usedWhen: [
      'Training neural networks and many linear models.',
      'Debugging training that diverges or does not improve.',
    ],
    qa: [
      { q: 'What happens if the learning rate is wrong?', a: 'Too high and the loss bounces around or blows up. Too low and training is slow or stuck. A learning rate sweep and a schedule are standard fixes.' },
      { q: 'Why use mini-batches?', a: 'They give a gradient estimate that is cheaper than the full dataset and less noisy than a single example, and they map efficiently onto GPUs. The noise can also help escape poor regions.' },
      { q: 'Adam or SGD with momentum?', a: 'Adam usually converges quickly with little tuning. SGD with momentum and a tuned schedule is often chosen in vision when best final generalization matters. Try both on your problem.' },
    ],
    pitfalls: [
      'Exploding or vanishing gradients in deep networks.',
      'Forgetting to shuffle training data each epoch.',
    ],
  },
  {
    id: 'neural-networks-backprop',
    name: 'Neural Networks and Backpropagation',
    area: 'Deep learning',
    short: 'Layers, activations, loss and how gradients flow backward.',
    summary: 'A neural network stacks layers of weighted sums followed by nonlinear activations. Backpropagation computes the gradient of the loss with respect to every weight by applying the chain rule from the output back to the input.',
    visuals: [
      { type: 'layers', cap: 'A small feed-forward network', layers: [
        { t: 'Input layer', s: 'features' },
        { t: 'Hidden layer(s)', s: 'weights, bias, activation such as ReLU' },
        { t: 'Output layer', s: 'softmax for classes, linear for regression' },
        { t: 'Loss', s: 'compare with the label' },
      ] },
      { type: 'flow', cap: 'Forward then backward', steps: [
        { t: 'Forward', s: 'compute activations and loss' },
        { t: 'Backward', s: 'chain rule gives each gradient' },
        { t: 'Optimizer step', s: 'update weights' },
      ] },
    ],
    ideas: [
      'Without nonlinear activations, a stack of linear layers collapses into one linear transform.',
      'ReLU is the common default for hidden layers. Softmax turns scores into class probabilities.',
      'Initialization and normalization (BatchNorm, LayerNorm) keep signals and gradients well scaled.',
      'Residual connections let gradients flow through very deep networks.',
      'Automatic differentiation in frameworks computes backpropagation for you.',
    ],
    usedWhen: [
      'Images, text, audio and other unstructured data.',
      'Large datasets where learned features beat hand-made ones.',
    ],
    avoidWhen: [
      'Small tabular datasets, where gradient boosted trees are often stronger and simpler.',
    ],
    qa: [
      { q: 'Why do we need activation functions?', a: 'They add nonlinearity. Without them, any number of layers is equivalent to a single linear model and cannot learn complex patterns.' },
      { q: 'What is backpropagation?', a: 'An efficient way to compute the gradient of the loss with respect to all parameters by reusing intermediate results while applying the chain rule from output to input.' },
      { q: 'What are vanishing gradients and how are they fixed?', a: 'In deep networks, gradients can shrink as they pass backward, especially with sigmoid or tanh, so early layers barely learn. Fixes include ReLU-type activations, residual connections, normalization and careful initialization.' },
    ],
    pitfalls: [
      'Using a network when a simple baseline would do.',
      'Not monitoring both training and validation loss.',
    ],
  },
  {
    id: 'transformers-attention',
    name: 'Transformers and Attention',
    area: 'Deep learning',
    short: 'Self-attention, the architecture behind modern language models.',
    summary: 'A transformer processes a sequence of tokens in parallel. Self-attention lets every token look at every other token and decide how much each matters, so context is combined directly rather than step by step.',
    visuals: [
      { type: 'flow', cap: 'Scaled dot-product attention', steps: [
        { t: 'Q, K, V', s: 'linear projections of each token' },
        { t: 'Scores', s: 'Q times K transposed' },
        { t: 'Scale + softmax', s: 'divide by sqrt(d_k), get weights' },
        { t: 'Weighted sum', s: 'weights times V' },
      ] },
      { type: 'layers', cap: 'One transformer block, stacked many times', layers: [
        { t: 'Token embeddings + position information', s: 'text becomes vectors' },
        { t: 'Multi-head self-attention', s: 'tokens gather context' },
        { t: 'Add and normalize', s: 'residual connection' },
        { t: 'Feed-forward network', s: 'per-token transformation' },
        { t: 'Add and normalize', s: 'residual connection' },
      ] },
    ],
    ideas: [
      'Attention output is softmax(Q K^T / sqrt(d_k)) V. Each head can learn a different kind of relationship.',
      'Self-attention cost grows with the square of the sequence length because every token attends to every other token.',
      'Encoder models (BERT style) see the whole input in both directions. Decoder-only models (GPT style) use a causal mask so each token sees only earlier tokens, which suits text generation.',
      'During generation, a KV cache stores keys and values of past tokens so they are not recomputed for each new token.',
      'The context window is the maximum number of tokens the model can attend to at once.',
    ],
    usedWhen: [
      'Language, code, and increasingly vision, audio and multimodal tasks.',
      'Transfer learning from large pretrained models.',
    ],
    avoidWhen: [
      'Tiny datasets or tight latency budgets where a smaller classic model suffices.',
    ],
    qa: [
      { q: 'Why divide by sqrt(d_k) in attention?', a: 'Dot products grow with the key dimension, which would push softmax into regions with extremely small gradients. Scaling keeps the values in a stable range.' },
      { q: 'Why is attention quadratic in sequence length?', a: 'Every token computes a score against every other token, giving n by n pairs. Long-context work uses tricks such as efficient attention kernels, sparse patterns or caching.' },
      { q: 'Encoder-only, decoder-only or encoder-decoder?', a: 'Encoder-only is good for understanding tasks such as classification and embeddings. Decoder-only is the standard for text generation. Encoder-decoder suits sequence-to-sequence tasks such as translation.' },
      { q: 'What does the KV cache do?', a: 'It saves the key and value vectors of tokens already processed, so generating each new token only computes attention for that token against the stored values. It trades memory for speed.' },
    ],
    pitfalls: [
      'Ignoring the memory cost of long contexts and large batches.',
      'Assuming longer context always means better use of the information in it.',
    ],
  },
  {
    id: 'rag',
    name: 'Retrieval-Augmented Generation (RAG)',
    area: 'LLM systems',
    short: 'Ground a language model in your own documents at query time.',
    summary: 'RAG retrieves relevant passages from an external knowledge base and gives them to a language model along with the question. The model answers using that context, which keeps answers current, private and traceable to sources.',
    visuals: [
      { type: 'flow', cap: 'Indexing pipeline (offline)', steps: [
        { t: 'Documents', s: 'PDFs, wiki, tickets' },
        { t: 'Chunk', s: 'split into passages' },
        { t: 'Embed', s: 'text to vectors' },
        { t: 'Vector index', s: 'plus metadata' },
      ] },
      { type: 'flow', cap: 'Query pipeline (online)', steps: [
        { t: 'Question', s: 'user input' },
        { t: 'Retrieve', s: 'top-k by similarity or hybrid search' },
        { t: 'Rerank', s: 'optional, sort by relevance' },
        { t: 'Prompt', s: 'question plus passages' },
        { t: 'LLM answer', s: 'with citations' },
      ] },
    ],
    ideas: [
      'Hybrid search combines keyword matching (such as BM25) with vector similarity and often beats either one alone.',
      'A reranker scores the retrieved candidates with a stronger model to improve the top results.',
      'Chunking matters: chunks that are too small lose context, too large dilute relevance. Overlap and structure-aware splitting help.',
      'Evaluate retrieval (is the right passage in the top k) and generation (is the answer faithful to the passages) separately.',
      'Metadata filters enforce access control and recency.',
    ],
    usedWhen: [
      'Answers must reflect private, fast-changing or large document collections.',
      'You need citations and the ability to update knowledge without retraining.',
    ],
    avoidWhen: [
      'The goal is to change the style, format or skills of the model. Fine-tuning fits that better.',
      'The knowledge is small enough to place directly in the prompt.',
    ],
    qa: [
      { q: 'RAG or fine-tuning?', a: 'RAG supplies knowledge at query time, so it is easy to update and cite. Fine-tuning changes model behavior, tone or task skill. They are complementary and many systems use both.' },
      { q: 'Why can a RAG system still hallucinate?', a: 'Retrieval may miss the right passage, return misleading ones, or the model may ignore the context. Improve retrieval and reranking, instruct the model to answer only from the context and say when it does not know, require citations and measure faithfulness.' },
      { q: 'How should I choose chunk size?', a: 'There is no universal value. Start with passages that hold one coherent idea, add some overlap, then tune against a labeled set of questions measuring retrieval hit rate.' },
    ],
    pitfalls: [
      'No evaluation set, so quality changes go unnoticed.',
      'Ignoring document permissions at retrieval time.',
      'Stale indexes that are never refreshed.',
    ],
  },
  {
    id: 'mlops-deployment',
    name: 'MLOps: Deploying and Monitoring Models',
    area: 'Production ML',
    short: 'Pipelines, serving patterns, drift and safe rollouts.',
    summary: 'MLOps applies engineering discipline to the whole model lifecycle: reproducible training, versioned artifacts, safe deployment and continuous monitoring. A model that is not monitored will quietly degrade.',
    visuals: [
      { type: 'flow', cap: 'The ML lifecycle loop', steps: [
        { t: 'Data', s: 'versioned and validated' },
        { t: 'Train', s: 'tracked experiments' },
        { t: 'Evaluate', s: 'offline gates' },
        { t: 'Register + deploy', s: 'canary or shadow' },
        { t: 'Monitor', s: 'quality, drift, latency' },
        { t: 'Retrain', s: 'on a trigger or schedule' },
      ] },
      { type: 'compare', cap: 'Safe rollout patterns', left: { title: 'Shadow deployment', items: ['New model gets a copy of live traffic', 'Its predictions are logged, not served', 'Zero user risk, good for validation'] }, right: { title: 'Canary release', items: ['A small share of real traffic uses the new model', 'Users see its output', 'Promote or roll back based on live metrics'] } },
    ],
    ideas: [
      'Serving patterns: batch (scheduled), online (low-latency API) and streaming.',
      'Training-serving skew happens when features are computed differently in training and in production. A feature store or shared code prevents it.',
      'Data drift means the input distribution changes. Concept drift means the relationship between inputs and the target changes. Both hurt accuracy.',
      'Version data, code, configuration and the model together so any result can be reproduced. Tools such as MLflow or Weights and Biases track experiments.',
      'Optimize serving with batching, quantization, model distillation and caching.',
    ],
    usedWhen: [
      'Any model that serves real users or business decisions.',
      'Teams where several people train and ship models.',
    ],
    qa: [
      { q: 'What is the difference between data drift and concept drift?', a: 'Data drift: the inputs look different from training data. Concept drift: the same inputs now map to different correct outputs, for example customer behavior changes. Monitor input distributions and, when labels arrive, prediction quality.' },
      { q: 'What is training-serving skew?', a: 'A mismatch between how features are produced in training and in production, causing worse live performance than offline metrics suggested. Reuse the same feature code and validate feature distributions.' },
      { q: 'Shadow or canary?', a: 'Use shadow first to compare behavior with no user impact, then canary to expose a small share of users and watch real metrics before full rollout.' },
    ],
    pitfalls: [
      'Only monitoring latency and not prediction quality.',
      'Manual, undocumented training steps that cannot be reproduced.',
      'No rollback plan.',
    ],
  },
  {
    id: 'distributed-training',
    name: 'Distributed Training',
    area: 'Production ML',
    short: 'Data, tensor and pipeline parallelism, sharded optimizers.',
    summary: 'Large models and datasets exceed one GPU, so training is spread across many devices. The strategies differ in what they split: the data, the layers or the individual tensors, and the optimizer state.',
    visuals: [
      { type: 'compare', cap: 'What gets split', left: { title: 'Data parallelism', items: ['Every GPU holds a full model copy', 'Each processes a different slice of the batch', 'Gradients are averaged with all-reduce'] }, right: { title: 'Model parallelism', items: ['The model is split across GPUs', 'Pipeline: groups of layers per GPU', 'Tensor: single layers split across GPUs'] } },
      { type: 'layers', dir: 'none', cap: 'Sharding memory with ZeRO or FSDP', layers: [
        { t: 'Stage 1', s: 'shard optimizer states' },
        { t: 'Stage 2', s: 'also shard gradients' },
        { t: 'Stage 3 / FSDP', s: 'also shard parameters, gather when needed' },
      ] },
    ],
    ideas: [
      'Training memory is dominated by parameters, gradients and optimizer states, plus activations.',
      'Mixed precision (bf16 or fp16) is faster and uses less memory. fp16 usually needs loss scaling, while bf16 has the range of fp32 and usually does not.',
      'Gradient accumulation simulates a larger batch by summing gradients over several small steps.',
      'Activation checkpointing saves memory by recomputing activations during the backward pass.',
      'Communication cost and network bandwidth often limit scaling more than compute.',
    ],
    usedWhen: [
      'The model does not fit on one device, or training takes too long on one.',
    ],
    avoidWhen: [
      'A single GPU can train the model in acceptable time. Distribution adds complexity and failure modes.',
    ],
    qa: [
      { q: 'When is data parallelism not enough?', a: 'When the model, its gradients and optimizer states do not fit in one GPU memory. Then you need sharding (ZeRO or FSDP) or model parallelism.' },
      { q: 'What do ZeRO and FSDP do?', a: 'They partition optimizer states, gradients and optionally parameters across data-parallel workers so each holds only a fraction, gathering pieces just in time. This cuts per-GPU memory while keeping the data-parallel programming model.' },
      { q: 'Why use mixed precision?', a: 'Lower-precision math is faster and halves memory for activations and weights. Keep a higher-precision master copy of weights and use loss scaling with fp16 to avoid numeric underflow.' },
    ],
    pitfalls: [
      'Not checkpointing often enough, losing days of work to a failure.',
      'Ignoring the effect of a larger global batch size on the learning rate.',
    ],
  },
];