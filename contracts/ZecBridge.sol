// SPDX-License-Identifier: MIT
pragma solidity 0.9.0;

import "./BridgeLoan.sol";

// A fixed allocation of valueless test dollars for one lender and one borrower.
contract BridgeDollar {
    string public constant symbol="tUSDT";
    uint8 public constant decimals=18;
    mapping(address=>uint256) public balanceOf;
    mapping(address=>mapping(address=>uint256)) public allowance;
    event Transfer(address indexed from,address indexed to,uint256 value);
    event Approval(address indexed owner,address indexed spender,uint256 value);
    constructor(address lender,address borrower) {
        balanceOf[lender]=0.5 ether;
        balanceOf[borrower]=0.00075 ether;
        emit Transfer(address(0),lender,0.5 ether);
        emit Transfer(address(0),borrower,0.00075 ether);
    }
    function approve(address spender,uint256 value) external returns(bool) {
        allowance[msg.sender][spender]=value;
        emit Approval(msg.sender,spender,value);
        return true;
    }
    function transfer(address to,uint256 value) external returns(bool) {
        return move(msg.sender,to,value);
    }
    function transferFrom(address from,address to,uint256 value) external returns(bool) {
        allowance[from][msg.sender]-=value;
        return move(from,to,value);
    }
    function move(address from,address to,uint256 value) private returns(bool) {
        require(to!=address(0));
        balanceOf[from]-=value;
        balanceOf[to]+=value;
        emit Transfer(from,to,value);
        return true;
    }
}

// Testnet only. One fresh vault, one outpoint, one loan, one redemption.
// The quorum attests to Zcash observations. This is not a Zcash light client.
contract ZecBridge {
    string public constant name="ZECNB test vault receipt";
    string public constant symbol="zZEC";
    uint8 public constant decimals=8;
    uint256 public constant LOT=300000;
    uint256 public constant PAYOUT=280000; // 20,000 zat reserved for the miner
    enum Phase { Awaiting, Backed, Redeeming, Paid }
    Phase public phase;
    uint256 public totalSupply;
    address public borrower;
    address public lender;
    BridgeDollar public dollar;
    BridgeLoan public loan;
    bytes20 public vault;
    bytes20 public destination;
    bytes32 public depositId;
    uint32 public outputIndex;
    bytes32 public payoutId;
    bool public paused;
    mapping(address=>bool) public operator;
    mapping(address=>uint256) public balanceOf;
    mapping(address=>mapping(address=>uint256)) public allowance;
    mapping(bytes32=>mapping(address=>bool)) public voted;
    mapping(bytes32=>uint8) public votes;
    event Transfer(address indexed from,address indexed to,uint256 value);
    event Approval(address indexed owner,address indexed spender,uint256 value);
    event Observed(bytes32 indexed observation,address indexed signer);
    event Minted(bytes32 indexed txid,uint32 vout,address indexed recipient);
    event Redemption(address indexed owner,bytes20 indexed recipient,uint256 amount);
    event Paid(bytes32 indexed txid);
    event Halted(address indexed by);
    constructor(address supplier,address recipient,bytes20 scriptHash,address[3] memory signers) {
        require(block.chainid==97 && scriptHash!=bytes20(0));
        for(uint256 i=0;i<3;i++) {
            address who=signers[i];
            require(who!=address(0) && who!=supplier && who!=recipient && !operator[who]);
            operator[who]=true;
        }
        lender=supplier;
        borrower=recipient;
        vault=scriptHash;
        dollar=new BridgeDollar(supplier,recipient);
        loan=new BridgeLoan(supplier,recipient,address(dollar),address(this));
    }
    // A single operator can permanently stop new exposure in this one-use vault.
    // Minting an already received deposit, repayment and exits remain possible.
    function halt() external {
        require(operator[msg.sender]);
        paused=true;
        emit Halted(msg.sender);
    }
    function attest(bytes32 id) private returns(bool) {
        require(operator[msg.sender] && !voted[id][msg.sender]);
        voted[id][msg.sender]=true;
        emit Observed(id,msg.sender);
        return ++votes[id]==2;
    }
    function confirmDeposit(bytes32 txid,uint32 index) external {
        require(phase==Phase.Awaiting && txid!=0);
        if(!attest(keccak256(abi.encode(phase,txid,index)))) return;
        phase=Phase.Backed;
        depositId=txid;
        outputIndex=index;
        totalSupply=LOT;
        balanceOf[borrower]=LOT;
        emit Transfer(address(0),borrower,LOT);
        emit Minted(txid,index,borrower);
    }
    function approve(address spender,uint256 value) external returns(bool) {
        require(msg.sender==borrower && spender==address(loan));
        require(value==0 || (!paused && value==LOT && balanceOf[msg.sender]==LOT));
        allowance[msg.sender][spender]=value;
        emit Approval(msg.sender,spender,value);
        return true;
    }
    function transferFrom(address from,address to,uint256 value) external returns(bool) {
        require(!paused && msg.sender==address(loan) && from==borrower && to==msg.sender && value==LOT);
        allowance[from][msg.sender]-=value;
        balanceOf[from]-=value;
        balanceOf[to]+=value;
        emit Transfer(from,to,value);
        return true;
    }
    function transfer(address to,uint256 value) external returns(bool) {
        require(msg.sender==address(loan) && (to==borrower || to==lender) && value==LOT);
        balanceOf[msg.sender]-=value;
        balanceOf[to]+=value;
        emit Transfer(msg.sender,to,value);
        return true;
    }
    function redeem(bytes20 recipient) external {
        require(phase==Phase.Backed && recipient!=0 && balanceOf[msg.sender]==LOT);
        allowance[msg.sender][address(loan)]=0;
        balanceOf[msg.sender]=0;
        totalSupply=0;
        destination=recipient;
        phase=Phase.Redeeming;
        emit Transfer(msg.sender,address(0),LOT);
        emit Redemption(msg.sender,recipient,PAYOUT);
    }
    function confirmPayout(bytes32 txid) external {
        require(phase==Phase.Redeeming && txid!=0 && txid!=depositId);
        if(!attest(keccak256(abi.encode(phase,txid,destination)))) return;
        phase=Phase.Paid;
        payoutId=txid;
        emit Paid(txid);
    }
    function reserves() external view returns(uint256 attested,uint256 circulating,uint256 pending) {
        return (phase==Phase.Backed || phase==Phase.Redeeming ? LOT : 0,totalSupply,phase==Phase.Redeeming ? LOT : 0);
    }
}
