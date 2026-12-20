// SPDX-License-Identifier: MIT
pragma solidity 0.9.0;

interface IAsset {
    function balanceOf(address owner) external view returns (uint256);
    function decimals() external view returns (uint8);
    function allowance(address owner,address spender) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// Single market. Native ZEC remains with the external vault signers. USDT never goes
/// through their wallets. No owner, mint authority for lender shares, or upgrade hooks.
contract ZecPool {
    uint256 constant RAY = 1e27;
    uint256 constant YEAR = 365 days;
    uint256 constant RATE = 8 * RAY / 100 / YEAR;
    uint256 constant MINIMUM = 1e15; // 0.001 USDT
    IAsset public immutable asset;
    uint256 public immutable started;
    uint256 public immutable cap;
    address[3] public operators;
    address[3] public publishers;
    struct Tick { uint192 price; uint64 time; }
    Tick[3] public ticks; // USDT per ZEC, scaled by 1e8
    mapping(bytes32 => uint256) public votes;
    mapping(bytes20 => address) public ownerOfVault;
    mapping(address => bytes20) public vault;
    mapping(bytes32 => bool) public credited;
    mapping(address => mapping(bytes32 => uint256)) public posted;
    mapping(bytes32 => bool) public payoutUsed;
    mapping(address => uint256) public collateral; // zatoshis
    mapping(address => uint256) public debtUnits;
    struct Exit { address owner; bytes20 destination; uint256 amount; bytes32 txid; uint32 output; }
    mapping(uint256 => Exit) public exits;
    uint256 public exitCount;
    uint256 public totalDebtUnits;
    uint256 public cash;
    uint256 public totalShares;
    mapping(address => uint256) private balances;
    // Lifetime flows distinguish principal from unrealized interest and losses.
    mapping(address => uint256) public supplied;
    mapping(address => uint256) public withdrawn;
    bool private executing;
    bool public paused;

    mapping(address => bool) public requested;
    mapping(address => uint256) public lastExit;
    event VaultRequested(address indexed owner);
    event Bound(address indexed owner, bytes20 indexed scriptHash);
    event Posted(address indexed owner, bytes32 indexed txid, uint32 output, uint256 amount);
    event Requested(uint256 indexed id, address indexed owner, bytes20 destination, uint256 amount);
    event Paid(uint256 indexed id, bytes32 txid, uint32 output);
    event Supplied(address indexed owner, uint256 amount, uint256 shares);
    event Redeemed(address indexed owner, uint256 amount, uint256 shares);
    event Borrowed(address indexed owner, uint256 amount);
    event Repaid(address indexed owner, uint256 amount);
    event Liquidated(address indexed owner, address indexed buyer, uint256 cost, uint256 seized, uint256 loss);
    event Voted(bytes32 indexed proposal, address indexed signer);
    event Price(address indexed signer, uint256 price, uint256 time);
    event Halt(bool paused);
    uint256 public pauseNonce;

    constructor(address token, address[3] memory signers, address[3] memory reporters, uint256 limit) {
        require(block.chainid == 56 || block.chainid == 31337);
        if (block.chainid == 56) require(token == 0x55d398326f99059fF775485246999027B3197955);
        require(IAsset(token).decimals() == 18 && limit >= 1 ether && limit <= 1_000_000 ether);
        for (uint256 i; i<3; ++i) {
            require(signers[i]!=address(0) && reporters[i]!=address(0));
            for (uint256 j; j<3; ++j) {
                require(signers[i]!=reporters[j]);
                if (i!=j) require(signers[i]!=signers[j] && reporters[i]!=reporters[j]);
            }
        }
        asset=IAsset(token); operators=signers; publishers=reporters; cap=limit; started=block.timestamp;
    }

    modifier lock() {
        require(!executing);
        executing=true;
        _;
        executing=false;
    }
    function vote(bytes32 proposal) internal returns(bool) {
        uint256 bit;
        for (uint256 i; i<3; ++i) if (operators[i]==msg.sender) bit=1<<i;
        uint256 prior=votes[proposal];
        require(bit!=0 && (prior & bit)==0, "invalid vote");
        votes[proposal]=prior | bit;
        emit Voted(proposal,msg.sender);
        return prior!=0;
    }
    function halt(bool state,uint256 nonce) external {
        require(paused!=state && nonce==pauseNonce);
        if(vote(keccak256(abi.encode("halt",state,nonce)))) {
            paused=state; ++pauseNonce; emit Halt(state);
        }
    }
    function requestVault() external {
        require(!paused && vault[msg.sender]==0 && !requested[msg.sender]);
        requested[msg.sender]=true;
        emit VaultRequested(msg.sender);
    }
    function bind(address owner, bytes20 scriptHash) external {
        require(requested[owner] && !paused && owner!=address(0) && scriptHash!=0 && vault[owner]==0 && ownerOfVault[scriptHash]==address(0));
        if(vote(keccak256(abi.encode("bind",owner,scriptHash)))) {
            ownerOfVault[scriptHash]=owner; vault[owner]=scriptHash;
            emit Bound(owner,scriptHash);
        }
    }
    function credit(bytes20 scriptHash,bytes32 txid,uint32 output,uint256 amount) external {
        address owner=ownerOfVault[scriptHash];
        bytes32 ref=keccak256(abi.encode(txid,output));
        require(owner!=address(0) && txid!=0 && amount>0 && amount<=21_000_000e8 && !credited[ref] && !payoutUsed[ref]);
        if(vote(keccak256(abi.encode("credit",scriptHash,ref,amount)))) {
            credited[ref]=true;
            collateral[owner]+=amount;
            posted[owner][txid]+=amount;
            emit Posted(owner,txid,output,amount);
        }
    }
    // Vault pays the stated ZEC amount. Operators fund network fees separately.
    function requestExit(bytes20 destination,uint256 amount) external {
        require(destination!=0 && amount>0 && debtUnits[msg.sender]==0);
        collateral[msg.sender]-=amount;
        exits[++exitCount]=Exit(msg.sender,destination,amount,0,0);
        lastExit[msg.sender]=exitCount;
        emit Requested(exitCount,msg.sender,destination,amount);
    }
    function confirmExit(uint256 id,bytes32 txid,uint32 output) external {
        Exit storage e=exits[id];
        bytes32 ref=keccak256(abi.encode(txid,output));
        require(e.owner!=address(0) && txid!=0 && e.txid==0 && !payoutUsed[ref] && !credited[ref]);
        if(vote(keccak256(abi.encode("paid",id,ref)))) {
            payoutUsed[ref]=true; e.txid=txid; e.output=output;
            emit Paid(id,txid,output);
        }
    }
    function publish(uint192 value,uint64 time) external {
        require(value>=1e6 && value<=1e14 && time<=block.timestamp && block.timestamp-time<=120);
        for(uint256 i; i<3; ++i) if (publishers[i]==msg.sender) {
            require(time>ticks[i].time);
            ticks[i]=Tick(value,time); emit Price(msg.sender,value,time); return;
        }
        revert("not reporter");
    }
    // Require agreement between independent fresh reporters. Zero blocks risk increases.
    function price() public view returns(uint256) {
        uint256[3] memory p;
        uint256 n;
        for(uint256 i; i<3; ++i) {
            Tick memory t=ticks[i];
            if(t.price>0 && block.timestamp-t.time<=300) p[n++]=t.price;
        }
        if(n<2) return 0;
        if(p[0]>p[1]) (p[0],p[1])=(p[1],p[0]);
        if(n==2) return p[1]*100<=p[0]*102 ? (p[1]+p[0])/2 : 0;
        if(p[1]>p[2]) (p[1],p[2])=(p[2],p[1]);
        if(p[0]>p[1]) (p[0],p[1])=(p[1],p[0]);
        return p[1]*100<=p[0]*102 || p[2]*100<=p[1]*102 ? p[1] : 0;
    }
    function index() public view returns(uint256 idx) {
        idx=RAY;
        uint256 factor=RAY+RATE;
        for(uint256 n=block.timestamp-started;n!=0;n>>=1) {
            if(n%2==1) idx=idx*factor/RAY;
            if(n>1) factor=factor*factor/RAY;
        }
    }
    function ceil(uint256 a,uint256 b) internal pure returns(uint256) {
        return a==0 ? 0 : (a-1)/b+1;
    }
    function debt(address user) public view returns(uint256) { return ceil(debtUnits[user]*index(),RAY); }
    function assets() public view returns(uint256) { return cash+totalDebtUnits*index()/RAY; }
    function shares(address user) public view returns(uint256) { return balances[user]; }
    function claim(address user) public view returns(uint256) {
        return totalShares==0 ? 0 : shares(user)*assets()/totalShares;
    }
    function pull(uint256 amount) internal {
        uint256 prior=asset.balanceOf(address(this));
        require(asset.transferFrom(msg.sender,address(this),amount) && asset.balanceOf(address(this))==prior+amount);
        cash+=amount;
    }
    function push(uint256 amount) internal {
        cash-=amount;
        uint256 prior=asset.balanceOf(msg.sender);
        require(asset.transfer(msg.sender,amount) && asset.balanceOf(msg.sender)==prior+amount);
    }
    function supply(uint256 amount,uint256 minShares) external lock {
        uint256 nav=assets();
        require(!paused && amount>=MINIMUM && nav+amount<=cap);
        uint256 minted=totalShares==0 ? amount : amount*totalShares/nav;
        require(minted>0 && minted>=minShares);
        pull(amount);
        supplied[msg.sender]+=amount;
        balances[msg.sender]+=minted; totalShares+=minted;
        emit Supplied(msg.sender,amount,minted);
    }
    function redeem(uint256 units,uint256 minAmount) external lock {
        require(units>0 && units<=shares(msg.sender));
        uint256 amount=units*assets()/totalShares;
        require(amount>0 && amount>=minAmount && amount<=cash);
        balances[msg.sender]-=units; totalShares-=units;
        withdrawn[msg.sender]+=amount;
        push(amount);
        emit Redeemed(msg.sender,amount,units);
    }
    // One draw per position. Collateral can be topped up until it is released.
    function borrow(uint256 amount,uint256 floor,uint256 deadline) external lock {
        uint256 p=price();
        require(!paused && block.timestamp<=deadline && p>0 && p>=floor && debtUnits[msg.sender]==0);
        require(amount>=MINIMUM && amount<=cash && amount<=cap);
        uint256 u=ceil(amount*RAY,index());
        require(ceil(u*index(),RAY)<=collateral[msg.sender]*p*40, "40% LTV");
        debtUnits[msg.sender]=u; totalDebtUnits+=u;
        push(amount);
        emit Borrowed(msg.sender,amount);
    }
    function repay(uint256 maximum) external lock {
        uint256 owed=debt(msg.sender);
        require(owed!=0 && maximum!=0);
        uint256 u=maximum>=owed ? debtUnits[msg.sender] : maximum*RAY/index();
        require(u>0);
        uint256 paid=ceil(u*index(),RAY);
        debtUnits[msg.sender]-=u; totalDebtUnits-=u;
        pull(paid);
        emit Repaid(msg.sender,paid);
    }
    // Invert floor(units * nav / totalShares), including rounding at the cash boundary.
    function liquidShares(address user) public view returns(uint256) {
        uint256 held=shares(user);
        uint256 nav=assets();
        if(held==0 || cash==0 || nav==0) return 0;
        uint256 available=((cash+1)*totalShares-1)/nav;
        uint256 units=held<available ? held : available;
        return units*nav/totalShares>0 ? units : 0;
    }
    struct ViewState {
        uint256 liquid;
        uint256 nav;
        uint256 supplyUnits;
        uint256 limit;
        uint256 quote;
        uint256 collateralZat;
        uint256 owed;
        uint256 owned;
        uint256 redeemable;
        bytes20 scriptHash;
        bool awaitingVault;
        bool halted;
        uint256 last;
        uint256 walletBalance;
        uint256 approved;
        address token;
        uint256 principalIn;
        uint256 paidOut;
        uint256 availableUnits;
    }
    function snapshot(address user) external view returns(ViewState memory v) {
        v.liquid=cash; v.nav=assets(); v.supplyUnits=totalShares; v.limit=cap; v.quote=price();
        v.collateralZat=collateral[user]; v.owed=debt(user); v.owned=shares(user);
        v.redeemable=claim(user); v.scriptHash=vault[user]; v.awaitingVault=requested[user];
        v.halted=paused; v.last=lastExit[user]; v.walletBalance=asset.balanceOf(user);
        v.principalIn=supplied[user]; v.paidOut=withdrawn[user]; v.availableUnits=liquidShares(user);
        v.approved=asset.allowance(user,address(this)); v.token=address(asset);
    }
    function liquidation(address owner) public view returns(uint256 cost,uint256 seized,uint256 loss) {
        uint256 p=price();
        uint256 owed=debt(owner);
        uint256 c=collateral[owner];
        require(p>0 && owed!=0 && owed>=c*p*65,"not liquidatable");
        uint256 recoverable=c*p*100*100/105;
        cost=owed<recoverable ? owed : recoverable;
        seized=cost==recoverable ? c : ceil(cost*105,p*10000);
        loss=owed-cost;
    }
    function liquidate(address owner,uint256 maxCost,uint256 minZec,uint256 deadline) external lock {
        require(!paused && owner!=msg.sender && block.timestamp<=deadline);
        (uint256 cost,uint256 seized,uint256 loss)=liquidation(owner);
        require(cost>0 && cost<=maxCost && seized>=minZec);
        totalDebtUnits-=debtUnits[owner]; debtUnits[owner]=0;
        collateral[owner]-=seized; collateral[msg.sender]+=seized;
        pull(cost);
        emit Liquidated(owner,msg.sender,cost,seized,loss);
    }
}
